# SPA Router Middleware

Express middleware that serves a single-page app (SPA) for each of its routes.

A SPA changes its URL with the History API, e.g. to `/book/right-ho-jeeves`, without loading a new page. But the server only has the app's HTML at `/`, so reloading `/book/right-ho-jeeves`, or following a link to it from elsewhere, gets a 404. This middleware serves the app's HTML for the routes you list, so the app loads and shows the right page.

It can also fill in the HTML on each request: app config for the browser (e.g. the logged-in user), template values (e.g. the title or the bundle's script tag), a full-site loader that shows while the app loads, cork-kube's build info, and a version for cache busting.

<!-- cork-theme:skip -->
## Documentation

The full reference, with examples, is in the [cork-theme docs site](https://cork-theme.library.ucdavis.edu/extensions/spa-router-middleware). It's generated from the JSDoc in [lib](./lib), so your editor shows the same documentation.
<!-- /cork-theme:skip -->

## Install

```bash
npm install @ucd-lib/spa-router-middleware
```

## How it works

[spaMiddleware](https://cork-theme.library.ucdavis.edu/extensions/spa-router-middleware/spaMiddleware) returns an Express router, which you add with `app.use`. It handles, in this order:

1. The root path (`/`), with `isRoot`.
2. Each of `appRoutes` and everything under it: `'book'` serves `/book` and `/book/right-ho-jeeves`, but not `/bookshelf`.
3. The app's static files, e.g. its bundle and images, with `static`.
4. With `enable404`, the app for any other path, with a 404 status, so it can show its own not-found page.
5. With `allRoutes` (instead of `appRoutes`), the app for any other path.

Add it after your API routes. Only GET and HEAD requests get the app; other methods go on to the next route. Its paths are relative to where it's added, so `app.use('/books', spaMiddleware(...))` serves the app under `/books`.

For each request, the HTML file is read and its placeholders are filled in:

- `{{config}}`: a script that sets `window.APP_CONFIG` to what `getConfig` gives.
- `{{loader}}`: a full-site loader, with the `loader` option.
- `{{assetVersion}}`: a version for cache busting, with the `assetVersion` option (see [Build info and asset versions](#build-info-and-asset-versions)).
- `{{anything}}`: each value `template` gives, e.g. `{{title}}`. These are inserted as HTML.

`getConfig` and `template` can return their data (or a promise of it), or pass it to the `next` callback they're given.

## Setup

```js
// server.js
import express from 'express';
import path from 'path';
import { spaMiddleware } from '@ucd-lib/spa-router-middleware';

const app = express();
const publicDir = path.join(import.meta.dirname, 'public');
const appRoutes = ['book', 'author', 'about'];

app.use('/api', apiRoutes);

app.use(spaMiddleware({
  htmlFile: path.join(publicDir, 'index.html'),
  isRoot: true,
  appRoutes,
  static: { dir: publicDir },
  loader: true,
  getConfig: (req) => ({ appRoutes, user: req.session?.user || null }),
  template: () => ({ title: 'The Wodehouse Collection' })
}));

app.listen(3000);
```

```html
<!-- public/index.html -->
<!doctype html>
<html>
  <head>
    <title>{{title}}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    {{config}}
    <script src="/js/app.js" defer></script>
  </head>
  <body>
    {{loader}}
    <book-app style="display: none;"></book-app>
  </body>
</html>
```

The default import, `import spaMiddleware from '@ucd-lib/spa-router-middleware'`, works too, as does passing the app in the options, `spaMiddleware({ app, ... })`, instead of `app.use`.

## Build info and asset versions

cork-kube, the UC Davis Library's deployment library, writes a JSON file into every image it builds, at `/cork-build-info/<image-name>.json`, recording what it was built from: the commit, tag, branch and so on. 

Two options use it:

- `buildInfo`: the image's name. It sends the build info to the browser as `APP_CONFIG.buildInfo`. Only the fields you name are sent, by default `name`, `tag`, `branch`, `commit` and `commitTime` (the file's `date`), never the whole file, so anything else in it stays on the server. It's `null` without the file.
- `assetVersion`: a version for the asset URLs, for cache busting. Put `{{assetVersion}}` in the HTML or a template value, e.g. `/js/app.js?v={{assetVersion}}`. It's a hash of the files you give, e.g. the bundle, so it changes exactly when they do. With `requestTime`, e.g. in development, it's the request's time instead.

```js
const isDev = process.env.APP_ENV === 'dev';

app.use(spaMiddleware({
  htmlFile: path.join(publicDir, 'index.html'),
  isRoot: true,
  appRoutes,
  static: { dir: publicDir },
  buildInfo: 'reading-room',
  assetVersion: {
    files: [path.join(publicDir, 'js/dist/reading-room.js')],
    requestTime: isDev
  },
  template: () => ({
    bundle: `<script src="/js/${isDev ? 'dev' : 'dist'}/reading-room.js?v={{assetVersion}}" defer></script>`
  })
}));
```

Server side, `getConfig` and `template` get `res.locals.buildInfo` (the whole file) and `res.locals.assetVersion`. `readBuildInfo` and `hashFiles` are exported from `@ucd-lib/spa-router-middleware/build-info` for use elsewhere on the server, e.g. in logs, without loading the middleware:

```js
import { readBuildInfo } from '@ucd-lib/spa-router-middleware/build-info';
```

## Full-site loaders

A full-site loader fills the window while the app's JavaScript loads. Choose one by name with the `loader` option (or `true` for the default), and put `{{loader}}` in the HTML. There's one so far, `'library-logo'`: the UC Davis Library logo with gold ripples. See [loaders](https://cork-theme.library.ucdavis.edu/extensions/spa-router-middleware/loaders), and [getLoader](https://cork-theme.library.ucdavis.edu/extensions/spa-router-middleware/loaders) for using one without the middleware.

Every loader's root element has the id `cork-site-loader`, so the app hides it the same way whichever is used, e.g. in its main element:

```js
firstUpdated() {
  document.querySelector('#cork-site-loader')?.remove();
  this.style.display = '';
}
```

## With cork-theme

The rest of the UC Davis Library's SPA stack runs in the browser: [cork-app-state](https://cork-theme.library.ucdavis.edu/extensions/cork-app-state) handles the app's routes once it has loaded. Give it the same routes, e.g. from `APP_CONFIG`:

```js
this.AppStateModel.init(window.APP_CONFIG.appRoutes);
```

<!-- cork-theme:skip -->
## Local Development

### Cork Theme Integration

cork-theme documents this package on its docs site, from the JSDoc in [lib](./lib) and the `corkTheme` field in [package.json](./package.json). So give anything public full JSDoc with examples, and add a file to the `!` exclusions in `corkTheme` if it isn't public.

To see your changes in cork-theme's docs site before releasing, link this checkout into cork-theme's dev environment: see [Developing an extension locally](https://github.com/ucd-library/cork-theme#developing-an-extension-locally).

### Adding a loader

Add a module to [lib/loaders](./lib/loaders) that exports the loader's HTML, with its styles inline. Give its root element the id `cork-site-loader`, start its classes and keyframes with `cork-site-loader`, and use the theme's color variables with fallbacks, e.g. `var(--ucd-blue, #022851)`. Then add it to `loaders` in [lib/loaders.js](./lib/loaders.js), with a line in its JSDoc.
<!-- /cork-theme:skip -->
