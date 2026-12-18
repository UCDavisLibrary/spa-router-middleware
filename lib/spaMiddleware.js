import path from 'path';
import fs from 'fs/promises';
import express from 'express';

import { getLoader } from './loaders.js';
import { readBuildInfo, pickBuildInfo, hashFiles } from './buildInfo.js';

/**
 * @function spaMiddleware
 * @description Serves a single-page app's (SPA's) HTML file for each of its routes, so a page reload, or a link from another
 * site, to e.g. /book/right-ho-jeeves gets the app instead of a 404. Optionally also serves the app's static files, and the
 * app as the 404 page.
 *
 * It returns an Express router: add it with app.use, after your API routes. The router handles, in this order:
 * 1. the root path (/), with isRoot;
 * 2. rootPath and everything under it, if set;
 * 3. the HTML file's own name, e.g. /index.html;
 * 4. each of appRoutes and everything under it, e.g. 'book' serves /book and /book/right-ho-jeeves, but not /bookshelf;
 * 5. the static files, with static;
 * 6. the app for any other path, with a 404 status, with enable404;
 * 7. the app for any other path, with allRoutes (instead of 4).
 *
 * Paths are relative to where the router is added, so app.use('/books', spaMiddleware(...)) serves the app under /books.
 * Only GET and HEAD requests get the app; other methods go on to the next route, as if it weren't there.
 *
 * The HTML file is read on each request, so changes to it show without a restart. These placeholders in it are filled in:
 * - {{config}}: a script setting window.APP_CONFIG to what getConfig gives, and the build info, if either is set;
 * - {{loader}}: the full-site loader, if loader is set (see getLoader);
 * - {{assetVersion}}: the asset version, if assetVersion is set. Filled in last, so it works inside template values too.
 * - {{key}}: for each key that template gives, its value. A template value replaces the loader too, if it has the key 'loader';
 *
 * Other placeholders are left as they are. In getConfig and template, req.path is relative to the route that matched, as
 * with any Express middleware, so use req.originalUrl for the whole path.
 * @param {Object} config - Options.
 * @param {String} config.htmlFile - The full path to the app's HTML file, e.g. path.join(__dirname, 'public/index.html').
 * @param {String[]} config.appRoutes - The app's routes, by first path segment, e.g. ['book', 'author'] for /book/... and
 * /author/.... Each is used in a regular expression as given, so leave out characters such as '.' and '('. Default: [].
 * @param {Boolean} config.allRoutes - Serve the app for every path not handled before it, including the static files,
 * instead of only appRoutes. Default: false.
 * @param {Boolean} config.isRoot - Serve the app at the root path, /. Default: false.
 * @param {String} config.rootPath - Also serve the app at this path and everything under it, e.g. '/app'. Adding the router
 * at a path, with app.use, does the same.
 * @param {Object} config.static - Serve the static files in a folder, e.g. the app's bundle and images, with express.static.
 * Needed for enable404, so the files are served before the 404 page.
 * @param {String} config.static.dir - The folder.
 * @param {String} config.static.basePath - The path to serve them under, e.g. '/assets'. Default: the root path.
 * @param {Object} config.static.opts - Options for express.static, e.g. { maxAge: '1d' }.
 * @param {Boolean} config.enable404 - Serve the app, with a 404 status, for any other path, so it can show its own not-found
 * page. Default: false.
 * @param {Boolean|String} config.loader - Fill {{loader}} with a full-site loader, shown until the app hides it: its name (see
 * loaders), or true for the default one, 'library-logo'. An unknown name throws.
 * @param {Function} config.getConfig - Gives the data for {{config}}, which is written to the page as window.APP_CONFIG, e.g. the
 * logged-in user. Called with (req, res, next) on each request: return the data (or a promise of it), or pass it to next.
 * The data is escaped, so values with '</script>' can't end the script.
 * @param {Function} config.template - Gives values for other placeholders, as an object, e.g. { title: 'Books' } for {{title}}.
 * Called with (req, res, next) on each request: return the object (or a promise of it), or pass it to next. Values are
 * inserted as given, as HTML, so escape anything from users.
 * @param {String|Object} config.buildInfo - Sends the build info cork-kube writes into the image (see readBuildInfo) to the browser,
 * as APP_CONFIG.buildInfo: the image's name, e.g. 'cork-theme' for /cork-build-info/cork-theme.json, or an object of options.
 * Only the named fields are sent, never the whole file, so anything else in it, now or added later, stays on the server.
 * The file is read once, when the router is made. Without the file, e.g. in local development, APP_CONFIG.buildInfo is null.
 * Server side, res.locals.buildInfo is the whole file, for getConfig and template.
 * @param {String} config.buildInfo.name - The image's name.
 * @param {String} config.buildInfo.dir - The folder. Default: '/cork-build-info'.
 * @param {String} config.buildInfo.configKey - The APP_CONFIG key. Default: 'buildInfo'. A key getConfig sets itself is kept.
 * @param {String[]} config.buildInfo.fields - The fields to send. Default: ['name', 'tag', 'branch', 'commit', 'commitTime'].
 * commitTime is the file's date, which is the commit's time, not the build time. Others are sent under their names in the file.
 * @param {Object} config.assetVersion - A version for the app's asset URLs, for cache busting, e.g. /js/app.js?v={{assetVersion}}.
 * It's the first of: the request time, with requestTime; a hash of files' contents (see hashFiles), taken when the router is made;
 * the build info's commit; the time the router was made. Fills {{assetVersion}}, and is res.locals.assetVersion for getConfig and template.
 * @param {String[]} config.assetVersion.files - Files to hash, e.g. the app's bundle. It changes exactly when they do.
 * @param {Boolean} config.assetVersion.requestTime - Use the request's time instead, e.g. in development, where the bundle is
 * rebuilt without a restart. Default: false.
 * @param {Object} config.app - The Express app, to add the router to it straight away, as before 1.0. Not needed with app.use.
 * @returns {Object} The Express router.
 * @example <caption>An app with a few routes</caption>
 * import express from 'express';
 * import path from 'path';
 * import { spaMiddleware } from '@ucd-lib/spa-router-middleware';
 *
 * const app = express();
 * const publicDir = path.join(import.meta.dirname, 'public');
 *
 * // API routes first, so they aren't served the app
 * app.use('/api', apiRoutes);
 *
 * app.use(spaMiddleware({
 *   htmlFile: path.join(publicDir, 'index.html'),
 *   isRoot: true,
 *   // handles /book, /book/right-ho-jeeves, /author/... and /about
 *   appRoutes: ['book', 'author', 'about'],
 *   static: { dir: publicDir }
 * }));
 *
 * app.listen(3000);
 *
 * @example <caption>Every route, and a loader</caption>
 * // any path that isn't a static file gets the app, so it handles not-found itself
 * app.use(spaMiddleware({
 *   htmlFile: path.join(publicDir, 'index.html'),
 *   isRoot: true,
 *   allRoutes: true,
 *   static: { dir: publicDir },
 *   loader: true
 * }));
 *
 * @example <caption>The app as the 404 page</caption>
 * // the app's routes get a 200, and any other path the app with a 404, so it can show its not-found page
 * app.use(spaMiddleware({
 *   htmlFile: path.join(publicDir, 'index.html'),
 *   isRoot: true,
 *   appRoutes: ['book', 'author'],
 *   static: { dir: publicDir },
 *   enable404: true
 * }));
 *
 * @example <caption>Under a path</caption>
 * // serves /books, /books/book/right-ho-jeeves and /books/js/app.js
 * app.use('/books', spaMiddleware({
 *   htmlFile: path.join(publicDir, 'index.html'),
 *   isRoot: true,
 *   appRoutes: ['book'],
 *   static: { dir: publicDir }
 * }));
 *
 * @example <caption>Config and template values</caption>
 * app.use(spaMiddleware({
 *   htmlFile: path.join(publicDir, 'index.html'),
 *   isRoot: true,
 *   appRoutes,
 *   static: { dir: publicDir, opts: { maxAge: '1d' } },
 *
 *   // window.APP_CONFIG in the browser
 *   getConfig: async (req) => ({
 *     appRoutes,
 *     user: req.session.user ? { loggedIn: true, username: req.session.user } : { loggedIn: false }
 *   }),
 *
 *   // {{title}} and {{bundle}}
 *   template: () => ({
 *     title: 'The Wodehouse Collection',
 *     bundle: `<script src="/js/app.js?v=${config.version}" defer></script>`
 *   })
 * }));
 *
 * @example <caption>Build info from cork-kube, and an asset version</caption>
 * const isDev = process.env.APP_ENV === 'dev';
 *
 * app.use(spaMiddleware({
 *   htmlFile: path.join(publicDir, 'index.html'),
 *   isRoot: true,
 *   appRoutes: ['book', 'author'],
 *   static: { dir: publicDir },
 *
 *   // reads /cork-build-info/reading-room.json, and sends only
 *   // APP_CONFIG.buildInfo = { name, tag, branch, commit, commitTime }
 *   buildInfo: 'reading-room',
 *   // or, choosing the fields: buildInfo: { name: 'reading-room', fields: ['tag', 'commit'] }
 *
 *   // a short hash of the bundle, taken at startup. In development, the request time instead
 *   assetVersion: {
 *     files: [path.join(publicDir, 'js/dist/reading-room.js')],
 *     requestTime: isDev
 *   },
 *
 *   template: () => ({
 *     title: 'The Wodehouse Collection',
 *     // {{assetVersion}} is filled in after the template's values, so it works here
 *     bundle: `<script src="/js/${isDev ? 'dev' : 'dist'}/reading-room.js?v={{assetVersion}}" defer></script>`
 *   })
 * }));
 *
 * @example <caption>The HTML file</caption>
 * <!doctype html>
 * <html>
 *   <head>
 *     <title>{{title}}</title>
 *     <meta name="viewport" content="width=device-width, initial-scale=1">
 *     <!-- becomes <script>window.APP_CONFIG = {...};</script> -->
 *     {{config}}
 *     {{bundle}}
 *   </head>
 *   <body>
 *     <!-- the full-site loader, with loader set -->
 *     {{loader}}
 *     <book-app style="display: none;"></book-app>
 *   </body>
 * </html>
 *
 * @example <caption>As before v1.0, without app.use</caption>
 * // passing the app, and passing data to next, still work
 * spaMiddleware({
 *   app,
 *   htmlFile: path.join(publicDir, 'index.html'),
 *   isRoot: true,
 *   appRoutes,
 *   getConfig: (req, res, next) => next({ appRoutes }),
 *   template: (req, res, next) => next({ title: 'The Wodehouse Collection' })
 * });
 */
export default function spaMiddleware(config={}) {
  const router = express.Router();
  const appRoutes = config.appRoutes || [];
  const loaderHtml = config.loader ? getLoader(config.loader === true ? undefined : config.loader) : null;
  const build = _readBuild(config);
  const handler = (opts={}) => (req, res, next) => _handleRequest(req, res, next, { ...opts, config, loaderHtml, build });

  if( config.isRoot ) {
    router.use(/^\/$/, handler());
  }
  if( config.rootPath ) {
    router.use(config.rootPath, handler());
  }

  const filename = path.parse(config.htmlFile).base;
  router.use(`/${filename}`, handler());

  if( !config.allRoutes ) {
    appRoutes.forEach(route => {
      router.use(new RegExp(`^\/${route}($|\/.*)`), handler());
    });
  }

  if( config.static ) {
    // copied, so the caller's options aren't changed
    const opts = { ...(config.static.opts || {}) };
    const basePath = config.static.basePath || opts.basePath;
    delete opts.basePath;
    if( config.enable404 ) {
      opts.fallthrough = true;
    }
    if( basePath ) {
      router.use(basePath, express.static(config.static.dir, opts));
    } else {
      router.use(express.static(config.static.dir, opts));
    }
  }

  if( config.enable404 ) {
    router.use(handler({ status: 404 }));
  }

  if( config.allRoutes ) {
    router.use(handler());
  }

  if( config.app ) {
    config.app.use(router);
  }

  return router;
}

/**
 * @description Sends the app's page for a GET or HEAD request, and passes any other method on. Errors, e.g. from getConfig, go to
 * Express's error handling.
 * @param {Object} req - The request.
 * @param {Object} res - The response.
 * @param {Function} next - Express's next.
 * @param {Object} opts - Options.
 * @param {Object} opts.config - spaMiddleware's config.
 * @param {String} opts.loaderHtml - The loader for {{loader}}, or null.
 * @param {Object} opts.build - The build info and asset version, from _readBuild.
 * @param {Number} opts.status - The status to send, e.g. 404. Default: 200.
 * @returns {Promise<void>}
 */
async function _handleRequest(req, res, next, opts={}) {
  if( req.method !== 'GET' && req.method !== 'HEAD' ) return next();
  try {
    const html = await _renderPage(req, res, opts);
    if( opts.status ) res.status(opts.status);
    res.set('Content-Type', 'text/html');
    res.send(html);
  } catch(e) {
    next(e);
  }
}

/**
 * @description Reads the build info and works out the asset version, once, when the router is made (see spaMiddleware's buildInfo
 * and assetVersion options).
 * @param {Object} config - spaMiddleware's config.
 * @returns {Object} { info, browserInfo, configKey, assetVersion }: the whole build info file (or null), the fields for the browser
 * (or null), the APP_CONFIG key, and the asset version, unless it's the request time (null then).
 */
function _readBuild(config) {
  const build = { info: null, browserInfo: null, configKey: null, assetVersion: null };

  if( config.buildInfo ) {
    const opts = typeof config.buildInfo === 'string' ? { name: config.buildInfo } : config.buildInfo;
    build.info = readBuildInfo(opts.name, { dir: opts.dir });
    build.browserInfo = pickBuildInfo(build.info, { fields: opts.fields });
    build.configKey = opts.configKey || 'buildInfo';
  }

  if( config.assetVersion && !config.assetVersion.requestTime ) {
    build.assetVersion = hashFiles(config.assetVersion.files || []) || build.info?.commit || String(Date.now());
  }

  return build;
}

/**
 * @description Reads the HTML file and fills in its placeholders: {{config}}, then {{loader}} and the template's keys, then
 * {{assetVersion}}. Sets res.locals.buildInfo and res.locals.assetVersion first, for getConfig and template.
 * @param {Object} req - The request.
 * @param {Object} res - The response.
 * @param {Object} opts - As for _handleRequest.
 * @returns {Promise<String>} The page.
 */
async function _renderPage(req, res, opts={}) {
  const { config, loaderHtml, build={} } = opts;
  let html = await fs.readFile(config.htmlFile, 'utf-8');

  let assetVersion = null;
  if( config.assetVersion ) {
    assetVersion = config.assetVersion.requestTime ? String(Date.now()) : build.assetVersion;
  }
  if( config.buildInfo ) res.locals.buildInfo = build.info;
  if( config.assetVersion ) res.locals.assetVersion = assetVersion;

  if( config.getConfig || config.buildInfo ) {
    let data = config.getConfig ? await _callDataFunction(config.getConfig, req, res) : {};
    // added to getConfig's object, unless it set the key itself
    const isObject = data === undefined || data === null || (typeof data === 'object' && !Array.isArray(data));
    if( config.buildInfo && isObject && !(build.configKey in (data || {})) ) {
      data = { ...(data || {}), [build.configKey]: build.browserInfo };
    }
    const script = `<script>var APP_CONFIG = ${_scriptSafeJson(data)};</script>`;
    html = html.replace('{{config}}', () => script);
  }

  const values = {};
  if( loaderHtml ) values.loader = loaderHtml;
  if( config.template ) {
    Object.assign(values, await _callDataFunction(config.template, req, res));
  }
  for( const key in values ) {
    html = html.replace(new RegExp(`{{${_escapeRegExp(key)}}}`, 'g'), () => values[key] ?? '');
  }

  // last, so it's filled in inside template values too
  if( config.assetVersion ) {
    html = html.replace(/{{assetVersion}}/g, () => assetVersion);
  }

  return html;
}

/**
 * @description Calls getConfig or template, which either returns its data (or a promise of it) or passes it to a callback.
 * Whichever comes first is used.
 * @param {Function} fn - The function.
 * @param {Object} req - The request.
 * @param {Object} res - The response.
 * @returns {Promise<*>} The data.
 */
function _callDataFunction(fn, req, res) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = data => {
      if( done ) return;
      done = true;
      resolve(data);
    };
    const fail = e => {
      if( done ) return;
      done = true;
      reject(e);
    };

    try {
      const result = fn(req, res, finish);
      if( result && typeof result.then === 'function' ) {
        result.then(data => {
          if( data !== undefined ) finish(data);
        }, fail);
      } else if( result !== undefined ) {
        finish(result);
      }
    } catch(e) {
      fail(e);
    }
  });
}

/**
 * @description JSON for inside a script tag: <, >, & and the line and paragraph separators are written as \u escapes, so a value
 * can't end the script (e.g. '</script>') or start an HTML comment. The parsed value is the same.
 * @param {*} data - The data.
 * @returns {String} The JSON.
 */
function _scriptSafeJson(data) {
  return (JSON.stringify(data) ?? 'undefined').replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/**
 * @description Escapes the characters with special meaning in a regular expression.
 * @param {String} text - The text.
 * @returns {String} The escaped text.
 */
function _escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
