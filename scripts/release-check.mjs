// 公开发布前跑（npm run release 先跑它）。试用包（npm run installer）不受它限制。
import { PROVIDER } from '../src/core/weather.mjs';
const stop = [];
if (!PROVIDER.commercialUse) stop.push(`天气数据源 ${PROVIDER.id} 只许非商业使用：换成商用许可的接口再发布`);
for (const s of stop) console.error('不能发布：' + s);
process.exit(stop.length ? 1 : 0);
