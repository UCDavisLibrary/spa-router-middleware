/**
 * @file Reads the build info that cork-kube writes into every image it builds, and versions assets for cache busting.
 * spaMiddleware's buildInfo and assetVersion options use these; import them from '@ucd-lib/spa-router-middleware/build-info'
 * to use them elsewhere on the server, e.g. to log the running version, without loading the middleware.
 */
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';

/**
 * @const DEFAULT_BUILD_INFO_FIELDS
 * @private
 * @description The build info fields sent to the browser by default (see spaMiddleware's buildInfo option). commitTime is the file's
 * date, renamed so it can't be taken for a build time.
 * @type {String[]}
 */
export const DEFAULT_BUILD_INFO_FIELDS = ['name', 'tag', 'branch', 'commit', 'commitTime'];

/**
 * @function readBuildInfo
 * @description Reads the build info that cork-kube writes into every image it builds, at /cork-build-info/<image-name>.json. It
 * records what source code the image was built from:
 *
 * | Field | Description |
 * | --- | --- |
 * | remote | Git remote URL (SSH or HTTPS) |
 * | httpRemote | Git remote URL, as HTTPS |
 * | commit | Short commit SHA that was built |
 * | tag | Git tag at the commit, if any |
 * | branch | Branch name at build time |
 * | name | Repository name |
 * | date | The **commit's** time, as an ISO 8601 string. Not the build time: the file has none |
 * | imageTag | Full Docker image tag that was pushed to the registry |
 *
 * Returns the whole file, for server-side use. Don't send it to the browser as it is: spaMiddleware's buildInfo option sends
 * only named fields.
 * @param {String} name - The image's name, e.g. 'cork-theme' for /cork-build-info/cork-theme.json.
 * @param {Object} opts - Options.
 * @param {String} opts.dir - The folder. Default: '/cork-build-info'.
 * @returns {Object|null} The build info, or null if the file is missing (e.g. in local development) or isn't valid JSON.
 * @example
 * import { readBuildInfo } from '@ucd-lib/spa-router-middleware/build-info';
 *
 * const buildInfo = readBuildInfo('reading-room');
 * if ( buildInfo ) logger.info(`Running ${buildInfo.tag || buildInfo.branch} (${buildInfo.commit})`);
 */
export function readBuildInfo(name, opts={}) {
  const file = path.join(opts.dir || '/cork-build-info', `${name}.json`);
  try {
    const info = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return info && typeof info === 'object' ? info : null;
  } catch(e) {
    return null;
  }
}

/**
 * @function pickBuildInfo
 * @description The build info fields that are safe to send to the browser: only those named, so anything else in the file, now
 * or added later, stays on the server. commitTime is the file's date (the commit's time). Fields the file doesn't have are left out.
 * @param {Object|null} info - The build info, from readBuildInfo.
 * @param {Object} opts - Options.
 * @param {String[]} opts.fields - The fields to keep. Default: DEFAULT_BUILD_INFO_FIELDS, ['name', 'tag', 'branch', 'commit', 'commitTime'].
 * @returns {Object|null} The chosen fields, or null without build info.
 * @example
 * pickBuildInfo(readBuildInfo('reading-room'), { fields: ['tag', 'commit'] });
 * // { tag: 'v1.2.0', commit: '746c593' }
 */
export function pickBuildInfo(info, opts={}) {
  if( !info ) return null;
  const fields = opts.fields || DEFAULT_BUILD_INFO_FIELDS;
  const picked = {};
  for( const field of fields ) {
    const value = field === 'commitTime' ? info.date : info[field];
    if( value !== undefined ) picked[field] = value;
  }
  return picked;
}

/**
 * @function hashFiles
 * @description A short hash of files' contents, e.g. to version an app's bundle in its URL for cache busting: it changes exactly
 * when the files do. Files that can't be read are skipped.
 * @param {String[]} files - The files' full paths.
 * @param {Object} opts - Options.
 * @param {Number} opts.length - How many hex characters to keep. Default: 12.
 * @returns {String|null} The hash (sha256, hex), or null if no file could be read.
 * @example
 * import { hashFiles } from '@ucd-lib/spa-router-middleware/build-info';
 *
 * const cssVersion = hashFiles([path.join(publicDir, 'css/site.css')]);
 */
export function hashFiles(files=[], opts={}) {
  const hash = crypto.createHash('sha256');
  let found = false;
  for( const file of files ) {
    try {
      hash.update(fs.readFileSync(file));
      found = true;
    } catch(e) {
      // skipped: missing or unreadable
    }
  }
  return found ? hash.digest('hex').slice(0, opts.length || 12) : null;
}
