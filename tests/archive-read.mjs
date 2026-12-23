// The backup check's one read of an archive (`read_backup`, scripts/install.sh, #4340), for the stand-ins of `docker`
// the installer's tests put on the PATH: one helper run, the archive on its standard input, that leaves what it read in
// `.install-lock/checked`.

// An arm of a shell stand-in's `case "$*"`: the read answered from what the test says the archive holds. Each value is a
// command that prints it; `engine` prints one Engine's .env, its folder's name in $name.
export const archiveReadArm = ({ entries, listing = `sed 's/^/-rw-r--r-- 0\\/0 0 2026-12-12 00:00 /' .install-lock/checked/entries`,
  manifest = ':', env = ':', engine = ':' }) => ` *':/checked '*)
  cat > /dev/null
  { ${entries}; } > .install-lock/checked/entries || exit 1
  { ${listing}; } > .install-lock/checked/listing
  if grep -Fxq .env.install .install-lock/checked/entries; then { ${env}; } > .install-lock/checked/env.install; fi
  if grep -Fxq engines.list .install-lock/checked/entries; then { ${manifest}; } > .install-lock/checked/engines.list; fi
  for name in $(sed -n 's#^\\.engines/\\([a-z0-9-]*\\)/\\.env$#\\1#p' .install-lock/checked/entries); do { ${engine}; } > ".install-lock/checked/engine.$name"; done;;`;

// A statement of a Node stand-in that has `args` (Docker's own arguments): the read run for real on a real archive with
// this machine's tools, the helper's /tmp and its mounted folder each at their place here. GNU tar reads a pattern as one
// only when told to, as BusyBox always does.
export const archiveReadHere = `{
 const mounted=args.find(arg=>String(arg).endsWith(':/checked'));
 if(mounted) {
  const { spawnSync }=await import('node:child_process');
  const { mkdtempSync, rmSync }=await import('node:fs');
  const own=mkdtempSync(process.cwd()+'/helper-');
  const script=args.at(-1).replaceAll('/tmp/',own+'/').replaceAll('/checked/',mounted.slice(0,-'/checked'.length-1)+'/').replaceAll('tar -xf','tar --wildcards -xf');
  const child=spawnSync('bash',['-ec',script],{stdio:'inherit'});
  rmSync(own,{recursive:true,force:true});
  process.exit(child.status??1);
 }
}`;
