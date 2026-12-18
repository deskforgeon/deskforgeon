// 自检会真的删文件、清记录：只许在 scripts/selftest.mjs 造出来的目录和沙盒注册表键里跑。少一样、或注册表键不在沙盒下，就不启动。
export const SANDBOX_KEY = /^Software\\Deskforgeon\\SelfTest\\[\w-][\w.-]*$/;
export function selftestAllowed(argv) {
  const arg = (n) => { const i = argv.indexOf(n); return i > 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
  return ['--data', '--desktop', '--clean-root', '--out', '--reg-root'].every((n) => arg(n)) && SANDBOX_KEY.test(arg('--reg-root'));
}
