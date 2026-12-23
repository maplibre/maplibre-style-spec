import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {execFileSync} from 'child_process';
import {parseArgs} from 'util';

/** The root of the style spec repository this script belongs to. */
const specRoot = path.resolve(import.meta.dirname, '..');

/** The repository the renderers pull the render tests from. */
const specRepository = 'https://github.com/maplibre/maplibre-style-spec';

/** The style spec's render tests, relative to its root. */
const specTests = 'test/integration/render/tests';

/** The files the render tests load through `local://` URLs, relative to the style spec's root. */
const specAssets = 'test/integration/render/assets';

/** The file at the root of a renderer's repository that describes its copy of the render tests. */
const configFile = 'render-test-sync.json';

/**
 * A renderer's copy of the style spec's render tests, read from {@link configFile}.
 *
 * Its folders hold the style spec's tests and assets alongside the renderer's own changes to them. The sync
 * tells the two apart by comparing both with the style spec at `commit`, so only the sync writes `commit`.
 */
type SyncConfig = {
    /** The style spec commit the copy was last brought up to date with. */
    commit: string;
    /** The renderer's copy of the style spec's `test/integration/render/tests`, relative to its root. */
    tests: string;
    /** The renderer's copy of the style spec's `test/integration/render/assets`, relative to its root. */
    assets: string;
    /** Files or folders inside `tests` or `assets` that belong to the renderer alone and are never synced. */
    localFiles?: string[];
};

/** A file as git identifies it: the id of its content, and whether it is a symbolic link. */
type Entry = {hash: string; link: boolean};

/** The files below a folder, keyed by their path relative to it. */
type Tree = Map<string, Entry>;

/** A folder of the style spec and the folder of a renderer's repository that holds its copy. */
type Pair = {spec: string; renderer: string};

/** The three versions of a folder a merge compares, and where the latter two are on disk. */
type MergeInput = {
    /** The folder at the style spec commit the renderer last synced with. */
    base: Tree;
    /** The folder being pulled from. */
    theirs: Tree;
    theirsDir: string;
    /** The folder being written to. */
    ours: Tree;
    oursDir: string;
    /** Whether a file, by its path relative to the folder, is left out of the sync. */
    isLocal: (file: string) => boolean;
    /** Put in front of each path in the report, to say which folder it is in. */
    label: string;
};

/** What a sync did and what it left alone, as paths labelled by their folder. */
type Report = {
    added: string[];
    changed: string[];
    removed: string[];
    /** Files both sides changed since the common commit, left as they are. */
    conflicts: string[];
};

function git(cwd: string, args: string[]): string {
    return execFileSync('git', args, {cwd, encoding: 'utf8', maxBuffer: 1 << 28});
}

/**
 * @param content - The content of a file, or the target of a symbolic link.
 * @returns The id git gives a blob with this content.
 */
function blobHash(content: Buffer): string {
    return crypto
        .createHash('sha1')
        .update(`blob ${content.length}\0`)
        .update(content)
        .digest('hex');
}

/**
 * Makes sure a repository has a commit, fetching it from `origin` when it does not. The commit a renderer
 * synced with can be on no branch, such as the head of a pull request that was squashed when merged, and
 * GitHub serves such a commit by its id.
 *
 * @param repo - The repository's root.
 * @param commit - The commit's id.
 */
function ensureCommit(repo: string, commit: string) {
    try {
        git(repo, ['cat-file', '-e', `${commit}^{commit}`]);
    } catch {
        git(repo, ['fetch', '--quiet', 'origin', commit]);
    }
}

/**
 * Lists a folder as it is in a commit, from git's trees alone, so the files' content need not be fetched.
 *
 * @param repo - The repository's root.
 * @param commit - The commit to read.
 * @param folder - The folder, relative to the repository's root.
 * @returns The files below `folder` in `commit`.
 */
function readCommit(repo: string, commit: string, folder: string): Tree {
    ensureCommit(repo, commit);
    const tree: Tree = new Map();
    const output = git(repo, ['ls-tree', '-r', '-z', '--full-tree', commit, '--', `${folder}/`]);
    for (const record of output.split('\0')) {
        if (!record) continue;
        const [meta, file] = record.split('\t');
        const [mode, , hash] = meta.split(' ');
        tree.set(path.posix.relative(folder, file), {hash, link: mode === '120000'});
    }
    return tree;
}

/**
 * Lists a folder of a working tree: its tracked files and the untracked ones git does not ignore, so test
 * results and other leftovers of a run are not synced.
 *
 * @param repo - The repository's root.
 * @param folder - The folder, relative to the repository's root.
 * @returns The files below `folder`.
 */
function readCheckout(repo: string, folder: string): Tree {
    const tree: Tree = new Map();
    const output = git(repo, [
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        `${folder}/`
    ]);
    for (const file of new Set(output.split('\0'))) {
        const fullPath = path.join(repo, file);
        const stats = file && fs.lstatSync(fullPath, {throwIfNoEntry: false});
        if (!stats) continue;
        const link = stats.isSymbolicLink();
        const content = link ? Buffer.from(fs.readlinkSync(fullPath)) : fs.readFileSync(fullPath);
        tree.set(path.posix.relative(folder, file), {hash: blobHash(content), link});
    }
    return tree;
}

function sameEntry(a: Entry | undefined, b: Entry | undefined): boolean {
    return a?.hash === b?.hash && a?.link === b?.link;
}

function copyEntry(fromDir: string, toDir: string, file: string, entry: Entry) {
    const from = path.join(fromDir, file);
    const to = path.join(toDir, file);
    fs.rmSync(to, {force: true});
    fs.mkdirSync(path.dirname(to), {recursive: true});
    if (entry.link) {
        fs.symlinkSync(fs.readlinkSync(from), to);
    } else {
        fs.copyFileSync(from, to);
    }
}

/**
 * Deletes a file, and the folders above it that it leaves empty.
 *
 * @param dir - The folder the deletion stays inside.
 * @param file - The file, relative to `dir`.
 */
function removeEntry(dir: string, file: string) {
    fs.rmSync(path.join(dir, file), {force: true});
    for (let parent = path.dirname(file); parent !== '.'; parent = path.dirname(parent)) {
        const fullPath = path.join(dir, parent);
        if (fs.readdirSync(fullPath).length > 0) break;
        fs.rmdirSync(fullPath);
    }
}

/**
 * Brings into `ours` the changes `theirs` made since `base`, file by file.
 *
 * A file that only `theirs` changed is taken from it, a deletion included. A file that only `ours` changed
 * is kept, so a test added on the side written to is never removed by a sync before the other side has it.
 * A file both changed, in different ways, is a conflict and is left as it is.
 *
 * @param input - The three versions of the folder.
 * @param report - Collects what the merge did.
 */
function merge(input: MergeInput, report: Report) {
    const {base, theirs, ours} = input;
    for (const file of new Set([...base.keys(), ...theirs.keys(), ...ours.keys()])) {
        if (input.isLocal(file)) continue;
        const [b, t, o] = [base.get(file), theirs.get(file), ours.get(file)];
        if (sameEntry(o, t) || sameEntry(t, b)) continue;

        const label = `${input.label}/${file}`;
        if (!sameEntry(o, b)) {
            report.conflicts.push(label);
        } else if (!t) {
            removeEntry(input.oursDir, file);
            report.removed.push(label);
        } else {
            copyEntry(input.theirsDir, input.oursDir, file, t);
            (o ? report.changed : report.added).push(label);
        }
    }
}

function readConfig(repo: string): SyncConfig | undefined {
    const file = path.join(repo, configFile);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
}

function writeConfig(repo: string, config: SyncConfig) {
    fs.writeFileSync(path.join(repo, configFile), `${JSON.stringify(config, null, 4)}\n`);
}

function pairs(config: SyncConfig): Pair[] {
    return [
        {spec: specTests, renderer: config.tests},
        {spec: specAssets, renderer: config.assets}
    ];
}

/**
 * @param config - The renderer's configuration.
 * @param pair - The folders the file is in.
 * @param file - The file, relative to the pair's folders.
 * @returns Whether the file is one of the renderer's own, never synced.
 */
function isLocalFile(config: SyncConfig, pair: Pair, file: string): boolean {
    const rendererPath = path.posix.join(pair.renderer, file);
    return (config.localFiles ?? []).some(
        (local) => rendererPath === local || rendererPath.startsWith(`${local}/`)
    );
}

function emptyReport(): Report {
    return {added: [], changed: [], removed: [], conflicts: []};
}

function hasChanges(report: Report): boolean {
    return report.added.length + report.changed.length + report.removed.length > 0;
}

function listSection(title: string, files: string[]): string[] {
    if (files.length === 0) return [];
    return [
        `<details><summary>${files.length} ${files.length === 1 ? 'file' : 'files'} ${title}</summary>`,
        '',
        ...files.map((file) => `- \`${file}\``),
        '',
        '</details>',
        ''
    ];
}

function describeReport(report: Report, conflictTitle: string): string[] {
    return [
        ...listSection('added', report.added),
        ...listSection('changed', report.changed),
        ...listSection('removed', report.removed),
        ...listSection(conflictTitle, report.conflicts)
    ];
}

/**
 * Clones a renderer's repository without its history, with only the root files and the folders its
 * {@link configFile} names.
 *
 * @param url - The repository's URL.
 * @returns The clone's folder, or undefined when the repository has no {@link configFile}.
 */
function cloneRenderer(url: string): string | undefined {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-test-sync-'));
    git(os.tmpdir(), ['clone', '--depth', '1', '--filter=blob:none', '--sparse', url, dir]);
    const config = readConfig(dir);
    if (!config) return undefined;
    git(dir, ['sparse-checkout', 'set', config.tests, config.assets]);
    return dir;
}

/**
 * Brings the render tests of the renderer repository at the current folder up to date with the style spec
 * checkout this script belongs to, and records the spec's commit when anything changed.
 *
 * @returns The description of the pull request that carries the changes.
 */
function pullSpec(): string {
    const config = readConfig('.');
    if (!config) throw new Error(`${configFile} not found in ${process.cwd()}`);

    const head = git(specRoot, ['rev-parse', 'HEAD']).trim();
    const report = emptyReport();
    for (const pair of pairs(config)) {
        merge(
            {
                base: readCommit(specRoot, config.commit, pair.spec),
                theirs: readCheckout(specRoot, pair.spec),
                theirsDir: path.join(specRoot, pair.spec),
                ours: readCheckout('.', pair.renderer),
                oursDir: pair.renderer,
                isLocal: (file) => isLocalFile(config, pair, file),
                label: pair.renderer
            },
            report
        );
    }
    if (hasChanges(report)) writeConfig('.', {...config, commit: head});

    return [
        `Brings the render tests up to date with ${specRepository}/commit/${head}.`,
        '',
        ...describeReport(report, 'changed both here and in the style spec, left as they are here'),
        'Workflows do not start on their own for a pull request opened by GitHub Actions: close and reopen it to run them. A failing test is fixed in a separate pull request, to this repository or to the style spec, because this branch is regenerated on every run.',
        ''
    ].join('\n');
}

/**
 * Brings into the style spec the changes a renderer made to its copy of the render tests since it last
 * synced.
 *
 * @param source - A checkout of the renderer's repository, or its URL.
 * @returns The description of the pull request that carries the changes, or undefined when the renderer
 * has no {@link configFile}.
 */
function pullRenderer(source: string): string | undefined {
    const rendererDir = fs.existsSync(source) ? source : cloneRenderer(source);
    const config = rendererDir && readConfig(rendererDir);
    if (!config) return undefined;

    const report = emptyReport();
    for (const pair of pairs(config)) {
        merge(
            {
                base: readCommit(specRoot, config.commit, pair.spec),
                theirs: readCheckout(rendererDir, pair.renderer),
                theirsDir: path.join(rendererDir, pair.renderer),
                ours: readCheckout(specRoot, pair.spec),
                oursDir: path.join(specRoot, pair.spec),
                isLocal: (file) => isLocalFile(config, pair, file),
                label: pair.spec
            },
            report
        );
    }

    return [
        `Brings in the render test changes made in ${source} since it was synced with ${specRepository}/commit/${config.commit}.`,
        '',
        ...describeReport(report, `changed both here and in ${source}, left as they are here`),
        'This branch is regenerated on every run, so a change to it belongs in a separate pull request.',
        ''
    ].join('\n');
}

/**
 * Copies the style spec's render tests and assets into the folders the {@link configFile} of the renderer
 * repository at the current folder names, overwriting what is there, and records the spec's commit.
 * This starts the sync: from then on a file in those folders that differs from the style spec is a change
 * the renderer made, and `pull-renderer` brings it into the style spec.
 */
function init() {
    const config = readConfig('.');
    if (!config) throw new Error(`${configFile} not found in ${process.cwd()}`);

    for (const pair of pairs(config)) {
        for (const [file, entry] of readCheckout(specRoot, pair.spec)) {
            if (!isLocalFile(config, pair, file))
                copyEntry(path.join(specRoot, pair.spec), pair.renderer, file, entry);
        }
    }
    writeConfig('.', {...config, commit: git(specRoot, ['rev-parse', 'HEAD']).trim()});
}

const {positionals, values} = parseArgs({
    allowPositionals: true,
    options: {
        summary: {type: 'string'}
    }
});

const [command, source] = positionals;
let description: string | undefined;
if (command === 'pull-spec') {
    description = pullSpec();
} else if (command === 'pull-renderer' && source) {
    description =
        pullRenderer(source) ?? `${source} has no ${configFile}, so there is nothing to sync.\n`;
} else if (command === 'init') {
    init();
} else {
    throw new Error(
        'Usage: sync-render-tests.ts pull-spec | pull-renderer <checkout or URL> | init [--summary <file>]'
    );
}

if (description) {
    console.log(description);
    if (values.summary) fs.writeFileSync(values.summary, description);
}
