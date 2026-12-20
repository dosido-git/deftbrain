// backend/routes/index.js
// Auto-discovers and mounts all route files in this directory.
// Each file exports an Express Router; routes are mounted under /api.

const express = require('express');
const fs = require('fs');
const path = require('path');
const { enterRouteStandard } = require('../lib/outputStandard');
const { resolvePartner } = require('../lib/partners');
// The partner a request came through (X-DB-Partner, sent by the page when the
// visit started on a partner page). Only a known, active id counts; anything
// else is ordinary traffic. Used only to total model cost per partner.
const partnerOf = req => {
  const id = String(req.get('x-db-partner') || '').slice(0, 80);
  const p = id ? resolvePartner(id) : null;
  return p && !p.retired ? p.id : null;
};
const { isTestClient, isBackgroundCall } = require('../lib/requestClient');

const router = express.Router();

// Worked out once per request; the per-module markers below read it.
router.use((req, res, next) => {
  req.caller = { test: isTestClient(req), background: isBackgroundCall(req) };
  next();
});

// Read all .js files in this directory (except index.js itself)
const routeDir = __dirname;
const files = fs.readdirSync(routeDir).filter(
  file => file.endsWith('.js') && file !== 'index.js'
);

files.forEach(file => {
  try {
    const routeModule = require(path.join(routeDir, file));
    // A reviewed tool sets `router.outputStandard = 'v2'` in its own file (see
    // PF-39). Every module mounts at '/', so this marker runs immediately
    // before its module and the last write before the matching handler wins.
    // Putting it in scope here rather than at each call site is the whole
    // point: a route's model calls inherit the contract without naming it,
    // including the ones that call anthropic.messages.create directly.
    const declared = routeModule.outputStandard || null;
    // The slug travels with the standard so every model call under this
    // request can attribute its token usage to the tool (see lib/claude.js).
    const slug = file.replace(/\.js$/, '');
    router.use('/', (req, res, next) => { enterRouteStandard(declared, slug, req.caller.test, req.body, partnerOf(req), req.caller.background); next(); });
    router.use('/', routeModule);
  } catch (err) {
    console.error(`  ❌ Failed to load route ${file}:`, err.message);
  }
});

module.exports = router;
