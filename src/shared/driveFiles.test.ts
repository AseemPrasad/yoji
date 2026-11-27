import { describe, expect, it } from 'vitest';
import { parseMarkdown } from './markdown';
import { chatDriveFiles, driveFileUrl, openDriveUrl, driveLink, inlineDriveFiles, linkedChips, linkedDriveFiles, messageScope, resolveDriveCode, withDriveFiles, type DriveFile } from './driveFiles';

const REPORT = "The PDF is ready: [x-viral-formats-report.pdf](drive://user-juniper/renders/launch/x-viral-formats-report.pdf). It's 26 pages, landscape and on brand.";
const pdf: DriveFile = { name: 'x-viral-formats-report.pdf', location: 'user-juniper', path: 'renders/launch/x-viral-formats-report.pdf' };

describe('driveLink', () => {
  it('reads drive:// links and ~/.capy/drive paths', () => {
    expect(driveLink('drive://user-juniper/renders/launch/x-viral-formats-report.pdf')).toEqual(pdf);
    expect(driveLink('/home/user/.capy/drive/user-juniper/renders/launch/x-viral-formats-report.pdf')).toEqual(pdf);
    expect(driveLink('~/.capy/drive/captain-halcyon/reports/notes.md')).toEqual({ name: 'notes.md', location: 'captain-halcyon', path: 'reports/notes.md' });
  });
  it('decodes escaped names and drops a query or fragment', () => {
    expect(driveLink('drive://org-lumen/specs/Launch%20plan.pdf#page=2')).toEqual({ name: 'Launch plan.pdf', location: 'org-lumen', path: 'specs/Launch plan.pdf' });
  });
  it('refuses folders, bare locations, parent hops and other schemes', () => {
    expect(driveLink('drive://user-juniper/renders/breakout/breakout-formats/')).toBeNull();
    expect(driveLink('drive://user-juniper')).toBeNull();
    expect(driveLink('drive://user-juniper/../secrets.md')).toBeNull();
    expect(driveLink('drive://user-juniper/a/%2E%2E/b.md')).toBeNull();
    expect(driveLink('https://example.com/a.pdf')).toBeNull();
    expect(driveLink('file_01ABC')).toBeNull();
  });
});

describe('linkedDriveFiles', () => {
  it('finds links, pictures and full paths once each, without trailing punctuation', () => {
    const text = `${REPORT}\n![cover](/home/user/.capy/drive/user-juniper/renders/office/01.jpg)\nSee ~/.capy/drive/captain-halcyon/notes/plan.md. Again: drive://user-juniper/renders/launch/x-viral-formats-report.pdf`;
    expect(linkedDriveFiles(text).map((f) => `${f.location}/${f.path}`)).toEqual(['user-juniper/renders/launch/x-viral-formats-report.pdf', 'user-juniper/renders/office/01.jpg', 'captain-halcyon/notes/plan.md']);
  });
});

describe('resolveDriveCode', () => {
  const report = { name: 'report.md', mediaType: 'text/markdown', fileId: 'f-report', location: 'captain-halcyon', path: 'reports/launch/report.md' };
  const chat = chatDriveFiles([
    { mine: false, text: REPORT },
    { mine: false, text: 'Two files.', files: [report, { name: 'README.md', mediaType: 'text/markdown', fileId: 'f-a', location: 'user-juniper', path: 'renders/a/README.md' }] },
    { mine: false, text: 'And [README](drive://user-juniper/renders/b/README.md)' },
    { mine: true, text: 'My drive://user-juniper/mine/only-mine.md link' },
  ]);
  const scope = { own: [], chat };

  it('matches a path, a location/path and the end of a path', () => {
    expect(resolveDriveCode('reports/launch/report.md', scope)).toMatchObject({ fileId: 'f-report' });
    expect(resolveDriveCode('captain-halcyon/reports/launch/report.md', scope)).toMatchObject({ fileId: 'f-report' });
    expect(resolveDriveCode('launch/x-viral-formats-report.pdf', scope)).toEqual(pdf);
    expect(resolveDriveCode('renders/a/README.md', scope)).toMatchObject({ fileId: 'f-a' });
  });
  it('matches a filename only one file has', () => {
    expect(resolveDriveCode('x-viral-formats-report.pdf', scope)).toEqual(pdf);
    expect(resolveDriveCode('report.md', scope)).toMatchObject({ path: 'reports/launch/report.md' });
  });
  it('takes a full drive path as written', () => {
    expect(resolveDriveCode('~/.capy/drive/user-juniper/renders/launch/x-viral-formats-report.pdf', scope)).toEqual(pdf);
    expect(resolveDriveCode('drive://org-lumen/AGENTS.md', scope)).toEqual({ name: 'AGENTS.md', location: 'org-lumen', path: 'AGENTS.md' });
  });
  it('leaves a filename two files share alone', () => {
    expect(resolveDriveCode('README.md', scope)).toBeNull();
  });
  it('leaves names and paths that match nothing alone', () => {
    expect(resolveDriveCode('other-report.pdf', scope)).toBeNull();
    expect(resolveDriveCode('reports/x.md', scope)).toBeNull();
    expect(resolveDriveCode('other/x-viral-formats-report.pdf', scope)).toBeNull();
    expect(resolveDriveCode('only-mine.md', scope)).toBeNull();
  });
  it('leaves code alone', () => {
    for (const code of ['foo.ts', 'npm run x', 'src/shared/driveFiles.ts', 'pnpm -s typecheck', 'a.b()', 'process.env.CAPY_KEY', 'https://capy.ai/drive', '--report.md', 'renders/breakout/breakout-formats/', 'report.md && ls']) expect(resolveDriveCode(code, scope)).toBeNull();
  });
  it("prefers the message's own files over the chat's", () => {
    const own = [{ name: 'README.md', fileId: 'f-own' }];
    expect(resolveDriveCode('README.md', { own, chat })).toEqual({ name: 'README.md', fileId: 'f-own' });
    expect(resolveDriveCode('README.md', { own: [...own, { name: 'README.md', fileId: 'f-own2' }], chat })).toBeNull();
  });
});

describe('withDriveFiles', () => {
  it("turns the Captain's drive link into a file with its copy when the chat has one", () => {
    const chat = chatDriveFiles([{ mine: false, text: 'Attached.', files: [{ ...pdf, mediaType: 'application/pdf', fileId: 'f-pdf' }] }]);
    const [p] = withDriveFiles(parseMarkdown(REPORT), messageScope({ mine: false, text: REPORT }, chat));
    expect(p).toMatchObject({ kind: 'p', parts: [{ kind: 'text' }, { kind: 'file', text: 'x-viral-formats-report.pdf', file: { ...pdf, fileId: 'f-pdf' } }, { kind: 'text' }] });
  });
  it('turns drive pictures and resolving code into files, and leaves other code and links', () => {
    const text = 'Read `x-viral-formats-report.pdf` and ![cover](/home/user/.capy/drive/user-juniper/c.jpg), not `foo.ts` or [docs](https://capy.ai)';
    const [b] = parseMarkdown(text);
    const parts = b?.kind === 'p' ? inlineDriveFiles(b.parts, { own: [], chat: [pdf] }) : [];
    expect(parts.map((p) => p.kind)).toEqual(['text', 'file', 'text', 'file', 'text', 'code', 'text', 'link']);
  });
});

describe('linkedChips', () => {
  it("adds the drive files a Captain message links but didn't deliver", () => {
    expect(linkedChips({ mine: false, text: REPORT }, [])).toEqual([{ ...pdf, mediaType: '' }]);
    expect(linkedChips({ mine: false, text: REPORT, files: [{ name: 'x-viral-formats-report.pdf', mediaType: 'application/pdf', fileId: 'f-pdf' }] }, [])).toEqual([]);
    expect(linkedChips({ mine: true, text: REPORT }, [])).toEqual([]);
  });
});

describe('driveFileUrl', () => {
  it("opens personal, organization and a known Captain's drive at the file, anything else on the Drive page", () => {
    expect(driveFileUrl(pdf)).toBe('https://capy.ai/drive/personal?file=renders%2Flaunch%2Fx-viral-formats-report.pdf');
    expect(driveFileUrl({ location: 'org-lumen', path: 'AGENTS.md' })).toBe('https://capy.ai/drive/organization?file=AGENTS.md');
    expect(driveFileUrl({ location: 'captain-halcyon', path: 'notes/plan.md' }, [{ id: 'jam_halcyon', name: 'Halcyon' }])).toBe('https://capy.ai/thread/jam_halcyon?pane=drive-file%3Anotes%2Fplan.md');
    expect(driveFileUrl({ location: 'captain-someone-else', path: 'a.md' }, [{ id: 'jam_x', name: 'Halcyon' }])).toBe('https://capy.ai/drive');
    expect(driveFileUrl({ location: 'project-orbit', path: 'a.md' })).toBe('https://capy.ai/drive');
  });
  it("opens a project's shared and personal drives on that project's page once the project is known", () => {
    const projects = [{ id: 'proj_1', name: 'Orbit' }, { id: 'proj_2', name: 'Lumen Site' }];
    expect(driveFileUrl({ location: 'project-orbit', path: 'skills/a.md' }, [], projects)).toBe('https://capy.ai/project/proj_1/drive/shared?file=skills%2Fa.md');
    expect(driveFileUrl({ location: 'project-user-lumen-site-juniper', path: 'notes.md' }, [], projects)).toBe('https://capy.ai/project/proj_2/drive/personal?file=notes.md');
    expect(driveFileUrl({ location: 'project-elsewhere', path: 'a.md' }, [], projects)).toBe('https://capy.ai/drive');
  });
  it('asks for the projects only to open a project drive, once', async () => {
    let asked = 0;
    const source = { capyProjects: async () => (asked++, [{ id: 'proj_1', name: 'Orbit' }]) };
    expect(await openDriveUrl({ location: 'user-juniper', path: 'a.md' }, [], source)).toBe('https://capy.ai/drive/personal?file=a.md');
    expect(asked).toBe(0);
    expect(await openDriveUrl({ location: 'project-orbit', path: 'a.md' }, [], source)).toBe('https://capy.ai/project/proj_1/drive/shared?file=a.md');
    expect(await openDriveUrl({ location: 'project-orbit', path: 'b.md' }, [], source)).toBe('https://capy.ai/project/proj_1/drive/shared?file=b.md');
    expect(asked).toBe(1);
  });
});
