import test from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../lib/doctor.mjs';

// Round-8 adversarial probes: redact() must scrub absolute paths even when the
// first POSIX segment is non-ASCII, when they arrive as file: URLs or UNC
// shares, when they contain spaces, and when a version string is path-shaped.

function reportWith(details, profiles = []) {
  return {
    schema: 'mugendai.doctor/1', generatedAt: 'x', host: {}, fingerprint: 'f',
    dsh: { found: true, home: '/home/al/.dsh', profiles, sessions: {}, skills: 0, workspaceCount: 0 },
    io: { tmp: true, home: true, encoding: 'utf-8' },
    checks: details.map((detail, i) => ({ id: 'note' + i, level: 'P2', ok: true, detail })),
    exit: 0,
  };
}

function withPosixHome(fn) {
  const oldUser = process.env.USERPROFILE; const oldHome = process.env.HOME;
  process.env.USERPROFILE = '/home/al'; process.env.HOME = '/home/al';
  try { fn(); } finally {
    if (oldUser === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldUser;
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  }
}


function withWindowsHome(fn) {
  const oldUser = process.env.USERPROFILE; const oldHome = process.env.HOME;
  process.env.USERPROFILE = 'C:\\Users\\Alice'; process.env.HOME = 'C:\\Users\\Alice';
  try { fn(); } finally {
    if (oldUser === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldUser;
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  }
}

test('redact scrubs non-ASCII POSIX paths, file URLs and UNC paths', () => {
  withPosixHome(() => {
    const out = redact(reportWith([
      'plain /opt/shared/secret',
      ...[';', '[', '{', '|', '&', '<', '>'].map((p) => 'lead ' + p + '/opt/secret/x'),
      'unicode /数据/秘密/file',
      'file url file:///opt/secret/file',
      'unc \\\\server\\share\\secret\\file.txt',
      'slashunc //server/share/secret/x',
      'rooted \\Windows\\System32\\secret\\x',
      'url https://example.com/opt/x',
      'relative and/or here',
    ]));
    const blob = JSON.stringify(out);
    assert.ok(!blob.includes('secret'), 'plain path / file-URL fragments must not survive');
    assert.ok(!blob.includes('数据') && !blob.includes('秘密'), 'a non-ASCII POSIX path must not survive');
    assert.ok(!blob.includes('server\\share'), 'a UNC path must not survive');
    assert.ok(!blob.includes('share/secret'), 'a //server/share path must not survive');
    assert.ok(!blob.includes('Windows\\System32'), 'a single-backslash rooted path must not survive');
    assert.ok(blob.includes('https://example.com/opt/x'), 'ordinary URLs must not be redacted');
    assert.ok(blob.includes('and/or'), 'relative fragments must not be redacted');
  });
});

test('redact scrubs whole absolute paths that contain spaces', () => {
  withPosixHome(() => {
    const out = redact(reportWith([
      'posix /opt/My Secret/x',
      'win C:\\Program Files\\secret\\x',
      'unc \\\\server\\share folder\\secret files\\x',
      'leader / My Secret/x',
    ]));
    const blob = JSON.stringify(out);
    for (const needle of ['Secret', 'secret', 'Program Files', 'share folder', 'server']) {
      assert.ok(!blob.includes(needle), 'a spaced absolute path leaked ' + JSON.stringify(needle));
    }
  });
});

test('redact scrubs a path-shaped dshVersion in the structured profile', () => {
  withPosixHome(() => {
    const out = redact(reportWith([], [{
      name: 'p', dshVersion: '/home/alice/secret-version', dshVersionSource: 'profile:@deepseek-ai/dsh',
      depCount: 0, installed: 0, bundleCount: 0, bundles: [], localSpecs: [],
    }]));
    const blob = JSON.stringify(out);
    assert.ok(!blob.includes('secret-version'), 'structured dshVersion must pass through the same scrubber');
    assert.ok(!blob.includes('alice'), 'dshVersion must not leak a path');
  });
});

test('redact covers punctuation-led UNC and backslash-root paths', () => {
  withPosixHome(() => {
    const out = redact(reportWith([
      ';\\server\\share\\secret\\file.txt',
      '[\\server\\share\\secret\\file.txt]',
      '<\\server\\share\\secret>',
      ';\\Windows\\System32\\secret\\x',
      ';//server/share/secret/x',
      '[//server/share/secret/x]',
    ]));
    const blob = JSON.stringify(out);
    for (const needle of ['secret', 'share', 'System32']) {
      assert.ok(!blob.includes(needle), 'a punctuation-led absolute path leaked ' + JSON.stringify(needle));
    }
  });
});

test('redact scrubs paths containing ~, < or > instead of stopping there', () => {
  withPosixHome(() => {
    const out = redact(reportWith([
      '/opt/secret~backup/x',
      'C:\\secret~backup\\x',
      'file:///opt/secret~backup/x',
      '/opt/a<b/c',
    ]));
    const blob = JSON.stringify(out);
    for (const needle of ['secret~backup', 'backup', '<b/c']) {
      assert.ok(!blob.includes(needle), 'a path tail after ~/<> leaked ' + JSON.stringify(needle));
    }
  });
});

test('redact keeps a URL that follows a path, and a non-ASCII backslash root is scrubbed', () => {
  withPosixHome(() => {
    const out = redact(reportWith([
      '/opt/secret/x https://example.com/opt/x',
      'C:\\Program Files\\secret https://example.com/opt/x',
      '\\数据\\秘密\\file',
    ]));
    const blob = JSON.stringify(out);
    assert.ok(!blob.includes('/opt/secret'), 'the path before the URL must be scrubbed');
    assert.ok(!blob.includes('Files\\secret'), 'the Windows path before the URL must be scrubbed');
    assert.ok(!blob.includes('数据') && !blob.includes('秘密'), 'a non-ASCII backslash root must be scrubbed');
    assert.equal((blob.match(/https:\/\/example\.com\/opt\/x/g) || []).length, 2, 'the URLs after the paths must survive');
  });
});

test('a URL is kept but paths inside it are still scrubbed', () => {
  withPosixHome(() => {
    const out = redact(reportWith([
      'https://ci.example.com/build?log=/etc/passwd',
      'https://host/Users/Alice/secret',
    ]));
    const blob = JSON.stringify(out);
    assert.ok(!blob.includes('/etc/passwd'), 'a path inside a URL query must still be scrubbed');
    assert.ok(!blob.includes('Alice/secret'), 'a /Users path inside a URL must still be scrubbed');
    assert.ok(blob.includes('https://ci.example.com/build?log='), 'the URL itself must survive');
  });
});

test('uppercase HTTP URLs are masked too and not swallowed by the preceding path', () => {
  withPosixHome(() => {
    const out = redact(reportWith(['/opt/secret HTTP://ci.example.com/build']));
    const blob = JSON.stringify(out);
    assert.ok(!blob.includes('secret'), 'the path must be scrubbed');
    assert.ok(blob.includes('HTTP://ci.example.com/build'), 'the uppercase HTTP URL must survive');
  });
});

test('Windows home children keep ~ and relative paths are not over-redacted', () => {
  withWindowsHome(() => {
    const report = reportWith(['home child C:\\Users\\Alice\\project\\out.log']);
    report.dsh.home = 'C:\\Users\\Alice\\.dsh';
    const out = redact(report);
    assert.ok(!JSON.stringify(out).includes('Alice'), 'Windows home must be scrubbed');
    assert.ok(out.checks[0].detail.includes('~\\project\\out.log'), 'a Windows home child must stay home-relative');
  });
  withPosixHome(() => {
    const blob = JSON.stringify(redact(reportWith(['./src/index.js', '../config.json'])));
    assert.ok(blob.includes('./src/index.js'), 'a ./ relative path must not be redacted');
    assert.ok(blob.includes('../config.json'), 'a ../ relative path must not be redacted');
  });
});

test('non-http scheme UNC forms are scrubbed too', () => {
  withPosixHome(() => {
    const blob = JSON.stringify(redact(reportWith(['smb://fileserver/secret-share'])));
    assert.ok(!blob.includes('fileserver'), 'an smb UNC host must be scrubbed');
    assert.ok(!blob.includes('secret-share'), 'an smb share name must be scrubbed');
  });
});

test('a home path inside a URL query is still fully scrubbed', () => {
  withPosixHome(() => {
    const blob = JSON.stringify(redact(reportWith([
      'https://ci.example.com/build?log=/home/al/secret',
      'https://ci.example.com/build?log=/Users/Alice/secret',
    ])));
    assert.ok(!blob.includes('secret'), 'a home path inside a URL query must not leak a suffix');
    assert.ok(blob.includes('https://ci.example.com/build?log='), 'the URL prefix must survive');
  });
});

test('a URL path containing spaces is scrubbed through the whole path', () => {
  withPosixHome(() => {
    const blob = JSON.stringify(redact(reportWith([
      'https://host/Users/Alice/My Documents/passwords.txt',
    ])));
    assert.ok(!blob.includes('Documents'), 'the tail of a spaced URL path must not leak');
    assert.ok(!blob.includes('passwords.txt'), 'the file name at the end of a spaced URL path must not leak');
  });
});

test('a known home path inside a URL path is scrubbed', () => {
  const oldUser = process.env.USERPROFILE; const oldHome = process.env.HOME;
  process.env.USERPROFILE = '/root'; process.env.HOME = '/root';
  try {
    const report = reportWith(['https://host/root/.ssh/id_rsa']);
    report.dsh.home = '/root/.dsh';
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('/root'), 'a home path inside a URL path must be scrubbed');
  } finally {
    if (oldUser === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldUser;
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  }
});

test('a known local spec inside a URL span is still scrubbed', () => {
  withPosixHome(() => {
    const report = reportWith(['see https://ci.example.com/build failed: file:../secret-pkg']);
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:../secret-pkg' }, { spec: '../secret-pkg' }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('secret-pkg'), 'a known local spec inside the URL match must not leak');
  });
});

test('a known spec containing an apostrophe is not split by URL masking', () => {
  withPosixHome(() => {
    const report = reportWith(["see https://ci.example.com/build failed: file:../O'Brien"]);
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file:../O'Brien" }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('Brien'), 'the tail after the quote must not leak');
  });
});

test('a home path containing an apostrophe is scrubbed whole inside a URL', () => {
  const oldUser = process.env.USERPROFILE; const oldHome = process.env.HOME;
  process.env.USERPROFILE = "/home/O'Brien"; process.env.HOME = "/home/O'Brien";
  try {
    const report = reportWith(["https://host/home/O'Brien/secret"]);
    report.dsh.home = "/home/O'Brien/.dsh";
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('Brien'), 'a quoted home path inside a URL must be scrubbed whole');
  } finally {
    if (oldUser === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldUser;
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  }
});

test('a known // spec is scrubbed inside an https URL', () => {
  withPosixHome(() => {
    const report = reportWith(['see https://fileserver/secret-share']);
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file://fileserver/secret-share' }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('fileserver'), 'the host part of a // known spec must not survive inside a URL');
    assert.ok(!blob.includes('secret-share'), 'the share part of a // known spec must not survive inside a URL');
  });
});

test('a second URL after whitespace is kept and masked separately', () => {
  withPosixHome(() => {
    const detail = redact(reportWith(['see https://a.example/x and https://b.example/y'])).checks[0].detail;
    assert.ok(detail.includes('https://a.example/x'), 'the first URL must survive');
    assert.ok(detail.includes('https://b.example/y'), 'a second URL after whitespace must not be swallowed');
  });
});

test('a quoted known path inside a URL does not leave the rest of the URL path visible', () => {
  withPosixHome(() => {
    const report = reportWith(["https://host/../O'Brien/etc/passwd"]);
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file:../O'Brien" }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('Brien'), 'the quoted known path must not leak');
    assert.ok(!blob.includes('passwd'), 'the URL path after the known value must still be scrubbed');
  });
});

test('a known path ending in a quote does not shield the following URL path', () => {
  withPosixHome(() => {
    const report = reportWith(["https://host/../O'/etc/passwd"]);
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file:../O'" }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('/etc/passwd'), 'the URL path after a quote-ending known value must still be scrubbed');
  });
});

test('a quoted // known spec inside an https URL is scrubbed through the rest of the URL path', () => {
  withPosixHome(() => {
    const report = reportWith(["https://fileserver/O'Brien/etc/passwd"]);
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file://fileserver/O'Brien" }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('Brien'), 'the quoted // known spec must not leak');
    assert.ok(!blob.includes('/etc/passwd'), 'the rest of the URL path after it must still be scrubbed');
  });
});

test('a literal placeholder-like sequence in the input never restores a known value', () => {
  withPosixHome(() => {
    const report = reportWith(['see \uE0000\uE001x']);
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file:../O'Brien" }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes("O'Brien"), 'a literal placeholder-like sequence must not restore a known value');
  });
});

test('adjacent known tokens do not create a false URL scheme marker', () => {
  const oldUser = process.env.USERPROFILE; const oldHome = process.env.HOME;
  process.env.USERPROFILE = '/root'; process.env.HOME = '/root';
  try {
    const report = reportWith(['see https://fileserver/secret-share/root/x']);
    report.dsh.home = '/root/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file://fileserver/secret-share' }] }];
    const blob = JSON.stringify(redact(report));
    assert.ok(!blob.includes('\\u0000'), 'no raw NUL should remain in the serialized redacted report');
    assert.ok(!blob.includes('secret-share'), 'the // known spec must be scrubbed');
  } finally {
    if (oldUser === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldUser;
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  }
});

test('a broken spec elsewhere does not stop an ordinary known spec being scrubbed whole', () => {
  withPosixHome(() => {
    const report = reportWith(['dep -> file:../CONFIDENTIAL/home/pkg']);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:../CONFIDENTIAL/home/pkg' }, { spec: "file:../O'Brien" }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('CONFIDENTIAL'), 'the whole known spec must be tokenized, not only its /home/ suffix');
  });
});

test('a broken spec elsewhere leaves home children ~-relative', () => {
  withPosixHome(() => {
    const report = reportWith(['see /home/al/project/out.log']);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file:../O'Brien" }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(detail.includes('~/project/out.log'), 'home children must stay home-relative even when another spec is broken');
  });
});

test('a placeholder and an ordinary known spec in one detail both become single tokens', () => {
  withPosixHome(() => {
    const report = reportWith(["dep -> file:../CONFIDENTIAL/home/pkg and x file:../O'Brien"]);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:../CONFIDENTIAL/home/pkg' }, { spec: "file:../O'Brien" }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('CONFIDENTIAL'), 'the ordinary known spec must be tokenized whole before the extra scrub');
    assert.ok(!detail.includes('Brien'), 'the broken known spec must be tokenized after it is restored');
  });
});

test('a known spec with a /home/ suffix inside a URL is tokenized whole', () => {
  withPosixHome(() => {
    const report = reportWith(['see https://ci.example.com/build failed: file:../CONFIDENTIAL/home/pkg']);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:../CONFIDENTIAL/home/pkg' }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('CONFIDENTIAL'), 'the known spec inside a URL must be tokenized whole before scrubPaths');
  });
});

test('a known value cannot match inside a broken-spec placeholder', () => {
  withPosixHome(() => {
    const report = reportWith(["see file:../O'Brien"]);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file:../O'Brien" }, { spec: 'file:0' }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('\uE000') && !detail.includes('MGD') && !detail.includes('Brien'), 'the placeholder must stay intact and be restored to a single token');
  });
});

test('a known spec inside a URL does not shield the path suffix after its token', () => {
  withPosixHome(() => {
    const report = reportWith(['see https://ci.example.com/build?log=/home/al/pkg/secret']);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:/home/al/pkg' }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('secret'), 'the path suffix after a spec token inside a URL must still be scrubbed');
  });
});

test('a spaced URL path continuation after a known spec token is scrubbed', () => {
  withPosixHome(() => {
    const report = reportWith(['see https://ci.example.com/build?log=/home/al/pkg secret/file']);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:/home/al/pkg' }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('secret'), 'a spaced continuation after a known spec token must still be scrubbed');
  });
});

test('a non-URL known spec token does not shield the path suffix after it', () => {
  withPosixHome(() => {
    const report = reportWith(['see file:/home/al/pkg/secret']);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:/home/al/pkg' }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('secret'), 'the path suffix after a spec token outside a URL must still be scrubbed');
  });
});

test('a mixed URL continuation after a spec token is scrubbed whole', () => {
  withPosixHome(() => {
    const report = reportWith(['see https://ci.example.com/build?log=/home/al/pkg secret/file /opt/shared/x']);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: 'file:/home/al/pkg' }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('secret'), 'the whole mixed continuation after a spec token must be scrubbed');
  });
});

test('a quoted known spec token keeps its URL continuation scrubbed', () => {
  withPosixHome(() => {
    const report = reportWith(["see https://ci.example.com/build?log=file:/home/al/O'Brien secret/file"]);
    report.dsh.home = '/home/al/.dsh';
    report.dsh.profiles = [{ name: 'p', localSpecs: [{ spec: "file:/home/al/O'Brien" }] }];
    const detail = redact(report).checks[0].detail;
    assert.ok(!detail.includes('secret'), 'the continuation after a quoted spec token must be scrubbed');
  });
});
