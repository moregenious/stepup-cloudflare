import { config } from '../lib/config.js';
import { json, route } from '../lib/http.js';
import { getStorage } from '../lib/storage/index.js';
import { shardPath, shardKeyFor, parseShardDoc, SETTINGS } from '../lib/shards.js';
import { festiveStyleOf } from '../../public/js/shared/festiveStyles.js';

/** New Year look ('' = off): the login page has no session, so it learns the setting here */
async function festiveStyle() {
  try {
    const shard = parseShardDoc(await getStorage().get(shardPath(shardKeyFor(SETTINGS, 'festive'))));
    return festiveStyleOf(shard.rows.festive?.d);
  } catch (e) {
    return '';
  }
}

/** Public client configuration */
export const GET = route(async () => json({
  success: true,
  platform: 'cloudflare',
  sync: 'poll',
  pollStaffSec: 15,
  pollStudentSec: 30,
  uploads: 'r2',
  uploadMaxMb: config.uploadMaxMb,
  festive: await festiveStyle()
}));
