// Enforces DeltaPro's tiers (see docs/architecture.md):
//   presentation  src/app/**/page.tsx, src/components/**   → calls the HTTP API only
//   API           src/app/api/**                            → parses, authorises, calls services
//   application   src/services/**, src/integrations/**      → business rules and transactions
//   data          src/lib/prisma.ts, src/server/db/**       → tenant-scoped Prisma client
// Fails the build when a file reaches past its neighbour tier.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";

const root = process.cwd();
const src = join(root, "src");

const isApi = f => f.startsWith("app/api/") || (f.startsWith("app/") && f.endsWith("/route.ts"));
const isUi = f => !isApi(f) && /^(app|components|hooks)\//.test(f);
const isApplication = f => /^(services|integrations|ai)\//.test(f);
const isData = f => f.startsWith("server/db/") || /^lib\/prisma\.ts$/.test(f);

const RULES = [
    { name: "API routes and UI must not touch the database client", from: f => isApi(f) || isUi(f), to: isData },
    { name: "UI must not import API code, services, integrations or server code", from: isUi, to: f => isApi(f) || isApplication(f) || f.startsWith("server/") },
    { name: "Services, shared and data code must not import the API or UI", from: f => !isApi(f) && !isUi(f), to: f => isApi(f) || isUi(f) },
    { name: "Data code must not import services", from: isData, to: isApplication },
];

function walk(dir) {
    return readdirSync(dir).flatMap(name => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
}

// Imports over several lines, `import()` and re-exports count too. Type-only imports disappear at build time.
const IMPORT = /\b(?:import|export)\s+(type\s)?[^;'"]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g;

function target(file, spec) {
    const path = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? posix.join(posix.dirname(file), spec) : null;
    return path && [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find(p => /\.tsx?$/.test(p) && existsSync(join(src, p)));
}

const violations = [];
for (const full of walk(src)) {
    const file = relative(src, full).split(sep).join("/");
    const text = readFileSync(full, "utf8");
    for (const m of text.matchAll(IMPORT)) {
        const to = !m[1] && target(file, m[2] ?? m[3]);
        if (!to) continue;
        const line = text.slice(0, m.index).split("\n").length;
        for (const rule of RULES) if (rule.from(file) && rule.to(to)) violations.push(`src/${file}:${line}  ${rule.name}\n    imports src/${to}`);
    }
}

if (violations.length) {
    console.error(`Layer check failed (${violations.length}):\n\n${violations.join("\n")}`);
    process.exit(1);
}
console.log("Layer check passed.");
