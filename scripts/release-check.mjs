// 公开发布前跑（npm run release 先跑它）。试用包（npm run installer）不受它限制。
import { PROVIDER } from '../src/core/weather.mjs';
import { KEYS } from '../src/core/update-keys.mjs';
import { SOURCES } from '../src/core/update-sources.mjs';
const stop = [];
if (!PROVIDER.commercialUse) stop.push(`天气数据源 ${PROVIDER.id} 只许非商业使用：换成商用许可的接口再发布`);
if (!Object.keys(KEYS).length) stop.push('程序里没有更新清单的公钥：装上以后就再也收不到更新');
if (!SOURCES.length || SOURCES.some((x) => !x.manifest.startsWith('https://'))) stop.push('更新来源要有，而且都要是 https');
for (const s of stop) console.error('不能发布：' + s);
process.exit(stop.length ? 1 : 0);
