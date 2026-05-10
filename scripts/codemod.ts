import type { Codemod } from "codemod:ast-grep";
import type JSON from "codemod:ast-grep/langs/json";
import type JS from "codemod:ast-grep/langs/javascript";
import type TS from "codemod:ast-grep/langs/typescript";
import type TSX from "codemod:ast-grep/langs/tsx";

type SupportedLanguage = JSON | JS | TS | TSX;

const solidNextVersion = "next";

const dependencySections = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

const packageVersionUpdates: Record<string, string> = {
  "@solidjs/web": solidNextVersion,
  "solid-js": solidNextVersion,
  "vite-plugin-solid": solidNextVersion,
};

const moduleRenames: Record<string, string> = {
  "solid-js/web": "@solidjs/web",
  "solid-js/store": "solid-js",
  "solid-js/h": "@solidjs/h",
  "solid-js/html": "@solidjs/html",
  "solid-js/universal": "@solidjs/universal",
  "solid-js/jsx-runtime": "@solidjs/web/jsx-runtime",
  "solid-js/jsx-dev-runtime": "@solidjs/web/jsx-dev-runtime",
};

const importSpecifierRenames: Record<string, string> = {
  ErrorBoundary: "Errored",
  Index: "For",
  Suspense: "Loading",
  SuspenseList: "Reveal",
  getListener: "getObserver",
  mergeProps: "merge",
  onMount: "onSettled",
  unwrap: "snapshot",
};

const callRenames: Record<string, string> = {
  getListener: "getObserver",
  mergeProps: "merge",
  onMount: "onSettled",
  unwrap: "snapshot",
};

const rendererTypes = new Set(["ComponentProps", "JSX"]);

const codemod: Codemod<SupportedLanguage> = async (root) => {
  const originalSource = root.source();
  let source = originalSource;

  if (isPackageManifest(root.relativeFilename(), root.filename(), source)) {
    source = updatePackageManifest(source);
    return source === originalSource ? null : source;
  }

  if (isTsConfig(root.relativeFilename(), root.filename(), source)) {
    source = updateTsConfig(source);
    return source === originalSource ? null : source;
  }

  const directlyImportedNames = collectDirectlyImportedRenameNames(originalSource);

  source = updateNamedImports(source);
  source = updateModulePathsInImports(source);
  source = renameCalls(source, directlyImportedNames);
  source = updateJsx(source, directlyImportedNames);
  source = updateSolidDirectives(source);

  return source === originalSource ? null : source;
};

function updatePackageManifest(source: string): string {
  let packageJson: PackageJson;

  try {
    packageJson = JSON.parse(source) as PackageJson;
  } catch {
    return source;
  }

  const solidSection = dependencySections.find((sectionName) => {
    return Object.hasOwn(packageJson[sectionName] ?? {}, "solid-js");
  });
  const hasSolidWebDependency = dependencySections.some((sectionName) => {
    return Object.hasOwn(packageJson[sectionName] ?? {}, "@solidjs/web");
  });

  for (const sectionName of dependencySections) {
    const dependencies = packageJson[sectionName];

    if (!isDependencyMap(dependencies)) {
      continue;
    }

    for (const [packageName, version] of Object.entries(packageVersionUpdates)) {
      if (Object.hasOwn(dependencies, packageName)) {
        dependencies[packageName] = version;
      }
    }
  }

  if (solidSection && !hasSolidWebDependency) {
    const dependencies = packageJson[solidSection];

    if (isDependencyMap(dependencies)) {
      packageJson[solidSection] = insertDependencyAfter(dependencies, "solid-js", "@solidjs/web", solidNextVersion);
    }
  }

  return `${JSON.stringify(packageJson, null, 2)}\n`;
}

type PackageJson = Record<string, unknown>;

type DependencyMap = Record<string, string>;

function isDependencyMap(value: unknown): value is DependencyMap {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPackageJsonObject(value: unknown): value is PackageJson {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function insertDependencyAfter(dependencies: DependencyMap, afterPackageName: string, packageName: string, version: string): DependencyMap {
  const nextDependencies: DependencyMap = {};
  let didInsert = false;

  for (const [currentPackageName, currentVersion] of Object.entries(dependencies)) {
    nextDependencies[currentPackageName] = currentVersion;

    if (currentPackageName === afterPackageName) {
      nextDependencies[packageName] = version;
      didInsert = true;
    }
  }

  if (!didInsert) {
    nextDependencies[packageName] = version;
  }

  return nextDependencies;
}

function isPackageManifest(relativeFilename: string, filename: string, source: string): boolean {
  return relativeFilename === "package.json" || filename.endsWith("/package.json") || isPackageManifestFixture(source);
}

function isPackageManifestFixture(source: string): boolean {
  return source.includes('"dependencies"') && (source.includes('"solid-js"') || source.includes('"vite-plugin-solid"'));
}

function updateTsConfig(source: string): string {
  let tsConfig: PackageJson;

  try {
    tsConfig = JSON.parse(source) as PackageJson;
  } catch {
    return source;
  }

  const compilerOptions = tsConfig.compilerOptions;

  if (!isPackageJsonObject(compilerOptions) || compilerOptions.jsxImportSource !== "solid-js") {
    return source;
  }

  compilerOptions.jsxImportSource = "@solidjs/web";

  return `${JSON.stringify(tsConfig, null, 2)}\n`;
}

function isTsConfig(relativeFilename: string, filename: string, source: string): boolean {
  return relativeFilename === "tsconfig.json" || filename.endsWith("/tsconfig.json") || isTsConfigFixture(source);
}

function isTsConfigFixture(source: string): boolean {
  return source.includes('"compilerOptions"') && source.includes('"jsxImportSource"');
}

function updateNamedImports(source: string): string {
  return replaceOutsideProtected(
    source,
    /import(\s+type)?\s*\{([\s\S]*?)\}\s*from\s*(["'])([^"']+)\3;?/g,
    (fullMatch: string, typeKeyword: string | undefined, specifierText: string, quote: string, modulePath: string) => {
      const nextModulePath = moduleRenames[modulePath] ?? modulePath;
      const shouldRenameSpecifiers = modulePath === "solid-js" || modulePath === "solid-js/store";
      const specifiers = splitSpecifiers(specifierText).map((specifier) => {
        return shouldRenameSpecifiers ? renameImportSpecifier(specifier) : specifier;
      });
      const rendererTypeSpecifiers: string[] = [];
      const remainingSpecifiers: string[] = [];

      for (const specifier of specifiers) {
        if (nextModulePath === "solid-js" && rendererTypes.has(getImportedName(specifier))) {
          rendererTypeSpecifiers.push(stripTypePrefix(specifier));
        } else {
          remainingSpecifiers.push(specifier);
        }
      }

      const imports: string[] = [];
      if (rendererTypeSpecifiers.length > 0) {
        imports.push(`import type { ${rendererTypeSpecifiers.join(", ")} } from ${quote}@solidjs/web${quote};`);
      }

      if (remainingSpecifiers.length > 0) {
        imports.push(`import${typeKeyword ?? ""} { ${remainingSpecifiers.join(", ")} } from ${quote}${nextModulePath}${quote};`);
      }

      if (imports.length === 1 && imports[0] && nextModulePath === modulePath && specifiers.every((specifier, index) => specifier === splitSpecifiers(specifierText)[index])) {
        return fullMatch;
      }

      const nextImport = imports.join("\n");
      return nextImport === "" || nextImport === fullMatch ? fullMatch : nextImport;
    },
  );
}

function updateModulePathsInImports(source: string): string {
  let nextSource = replaceOutsideProtected(
    source,
    /(^|\n)([ \t]*import\b[\s\S]*?\bfrom\s*)(["'])([^"']+)\3/g,
    (fullMatch: string, lineStart: string, importStart: string, quote: string, modulePath: string) => {
      const nextModulePath = moduleRenames[modulePath];
      return nextModulePath ? `${lineStart}${importStart}${quote}${nextModulePath}${quote}` : fullMatch;
    },
  );

  nextSource = replaceOutsideProtected(
    nextSource,
    /(^|\n)([ \t]*import\s*)(["'])([^"']+)\3/g,
    (fullMatch: string, lineStart: string, importStart: string, quote: string, modulePath: string) => {
      const nextModulePath = moduleRenames[modulePath];
      return nextModulePath ? `${lineStart}${importStart}${quote}${nextModulePath}${quote}` : fullMatch;
    },
  );

  return nextSource;
}

function splitSpecifiers(specifierText: string): string[] {
  return specifierText
    .split(",")
    .map((specifier) => specifier.trim())
    .filter((specifier) => specifier.length > 0);
}

function renameImportSpecifier(specifier: string): string {
  const typePrefix = specifier.startsWith("type ") ? "type " : "";
  const specifierBody = stripTypePrefix(specifier);
  const importedName = getImportedName(specifierBody);
  const renamedImport = importSpecifierRenames[importedName];

  if (!renamedImport) {
    return specifier;
  }

  return `${typePrefix}${renamedImport}${specifierBody.slice(importedName.length)}`;
}

function stripTypePrefix(specifier: string): string {
  return specifier.replace(/^type\s+/, "");
}

function getImportedName(specifier: string): string {
  const body = stripTypePrefix(specifier).trim();
  const match = /^[$A-Z_a-z][$\w]*/.exec(body);
  return match?.[0] ?? body;
}

function renameCalls(source: string, directlyImportedNames: ReadonlySet<string>): string {
  let nextSource = source;

  for (const [from, to] of Object.entries(callRenames)) {
    if (directlyImportedNames.has(from)) {
      nextSource = replaceOutsideProtected(nextSource, new RegExp(`\\b${escapeRegExp(from)}\\s*\\(`, "g"), () => `${to}(`);
    }
  }

  return nextSource;
}

function updateJsx(source: string, directlyImportedNames: ReadonlySet<string>): string {
  let nextSource = source;

  nextSource = directlyImportedNames.has("SuspenseList") ? renameJsxTag(nextSource, "SuspenseList", "Reveal") : nextSource;
  nextSource = directlyImportedNames.has("Suspense") ? renameJsxTag(nextSource, "Suspense", "Loading") : nextSource;
  nextSource = directlyImportedNames.has("ErrorBoundary") ? renameJsxTag(nextSource, "ErrorBoundary", "Errored") : nextSource;
  nextSource = directlyImportedNames.has("Index") ? replaceIndexTags(nextSource) : nextSource;
  nextSource = replaceContextProviderTags(nextSource);
  nextSource = updateRevealProps(nextSource);
  nextSource = directlyImportedNames.has("Index") ? updateIndexChildAccessors(nextSource) : nextSource;

  return nextSource;
}

function renameJsxTag(source: string, from: string, to: string): string {
  return replaceOutsideProtected(source, new RegExp(`(<\\/?)${escapeRegExp(from)}(?=[\\s>/])`, "g"), (fullMatch: string, tagStart: string) => {
    return `${tagStart}${to}`;
  });
}

function replaceIndexTags(source: string): string {
  const withOpeningTags = replaceOutsideProtected(
    source,
    /<Index(?=[\s>])([^>]*)>/g,
    (fullMatch: string, attributes: string) => {
      if (attributes.includes("keyed=")) {
        return fullMatch.replace("<Index", "<For");
      }

      return `<For${attributes} keyed={false}>`;
    },
  );

  return replaceOutsideProtected(withOpeningTags, /<\/Index>/g, () => "</For>");
}

function replaceContextProviderTags(source: string): string {
  const withoutOpeningProviders = replaceOutsideProtected(
    source,
    /<([$A-Z_a-z][$\w]*)\.Provider(?=[\s>/])/g,
    (_fullMatch: string, contextName: string) => `<${contextName}`,
  );

  return replaceOutsideProtected(
    withoutOpeningProviders,
    /<\/([$A-Z_a-z][$\w]*)\.Provider>/g,
    (_fullMatch: string, contextName: string) => `</${contextName}>`,
  );
}

function updateRevealProps(source: string): string {
  return replaceOutsideProtected(
    replaceOutsideProtected(
      replaceOutsideProtected(source, /\s+revealOrder=(["'])together\1/g, () => ' order="together"'),
      /\s+revealOrder=(["'])forwards\1/g,
      () => "",
    ),
    /\s+tail=(["'])collapsed\1/g,
    () => " collapsed",
  );
}

function updateIndexChildAccessors(source: string): string {
  return replaceOutsideProtected(
    source,
    /(<For\b[^>]*\bkeyed=\{false\}[^>]*>\s*\{\s*\([$A-Z_a-z][$\w]*\s*,\s*([$A-Z_a-z][$\w]*)\)\s*=>)([\s\S]*?)(\}\s*<\/For>)/g,
    (_fullMatch: string, start: string, indexName: string, body: string, end: string) => {
      const indexExpression = new RegExp(`\\{\\s*${escapeRegExp(indexName)}\\s*\\}`, "g");
      return `${start}${replaceOutsideProtected(body, indexExpression, () => `{${indexName}()}`)}${end}`;
    },
  );
}

function updateSolidDirectives(source: string): string {
  return replaceOutsideProtected(source, /<([$A-Z_a-z][$\w.:-]*)([^<>]*?)>/g, (fullMatch: string, tagName: string, attributes: string) => {
    if (fullMatch.startsWith("</") || tagName.includes(":")) {
      return fullMatch;
    }

    let nextAttributes = attributes.replace(/\s(?:attr|bool):([$A-Z_a-z][$\w:-]*)=/g, " $1=");
    const classListAttribute = findJsxAttribute(nextAttributes, "classList");

    if (classListAttribute) {
      const classAttribute = findJsxAttribute(nextAttributes, "class");
      const classValue = classAttribute?.value;
      const classListValue = classListAttribute.value;

      nextAttributes = removeAttribute(nextAttributes, classListAttribute);
      if (classAttribute) {
        nextAttributes = removeAttribute(nextAttributes, classAttribute);
      }

      nextAttributes = appendJsxAttribute(nextAttributes, buildClassAttribute(classValue, classListValue));
    }

    const useDirectives = findUseDirectives(nextAttributes);
    if (useDirectives.length > 0) {
      for (const directive of [...useDirectives].reverse()) {
        nextAttributes = removeAttribute(nextAttributes, directive);
      }

      nextAttributes = appendJsxAttribute(nextAttributes, buildRefAttribute(useDirectives));
    }

    return `<${tagName}${nextAttributes}>`;
  });
}

type JsxAttribute = {
  end: number;
  name: string;
  start: number;
  value: string;
};

function findJsxAttribute(attributes: string, name: string): JsxAttribute | null {
  const pattern = new RegExp(`\\s${escapeRegExp(name)}=`, "g");
  const match = pattern.exec(attributes);

  if (!match) {
    return null;
  }

  const valueStart = match.index + match[0].length;
  const valueEnd = readJsxAttributeValueEnd(attributes, valueStart);

  return {
    end: valueEnd,
    name,
    start: match.index,
    value: attributes.slice(valueStart, valueEnd),
  };
}

function findUseDirectives(attributes: string): JsxAttribute[] {
  const directives: JsxAttribute[] = [];
  const pattern = /\suse:([$A-Z_a-z][$\w]*)=/g;
  let match = pattern.exec(attributes);

  while (match) {
    const directiveName = match[1];
    if (directiveName) {
      const valueStart = match.index + match[0].length;
      const valueEnd = readJsxAttributeValueEnd(attributes, valueStart);

      directives.push({
        end: valueEnd,
        name: directiveName,
        start: match.index,
        value: attributes.slice(valueStart, valueEnd),
      });
    }

    match = pattern.exec(attributes);
  }

  return directives;
}

function readJsxAttributeValueEnd(text: string, valueStart: number): number {
  const firstCharacter = text[valueStart];

  if (firstCharacter === '"' || firstCharacter === "'") {
    const closingQuote = text.indexOf(firstCharacter, valueStart + 1);
    return closingQuote === -1 ? text.length : closingQuote + 1;
  }

  if (firstCharacter !== "{") {
    const match = /\s/.exec(text.slice(valueStart));
    return match ? valueStart + match.index : text.length;
  }

  let depth = 0;
  let quote: string | null = null;

  for (let index = valueStart; index < text.length; index += 1) {
    const character = text[index];
    const previousCharacter = text[index - 1];

    if (!character) {
      return text.length;
    }

    if (quote) {
      if (character === quote && previousCharacter !== "\\") {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === "'" || character === "`") {
      quote = character;
      continue;
    }

    if (character === "{") {
      depth += 1;
    } else if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
  }

  return text.length;
}

function removeAttribute(attributes: string, attribute: Pick<JsxAttribute, "end" | "start">): string {
  return `${attributes.slice(0, attribute.start)}${attributes.slice(attribute.end)}`;
}

function appendJsxAttribute(attributes: string, attributeText: string): string {
  const selfClosingMatch = /\s*\/\s*$/.exec(attributes);

  if (!selfClosingMatch) {
    return `${attributes} ${attributeText}`;
  }

  return `${attributes.slice(0, selfClosingMatch.index)} ${attributeText}${selfClosingMatch[0]}`;
}

function buildClassAttribute(classValue: string | undefined, classListValue: string): string {
  const classListExpression = unwrapJsxExpression(classListValue);

  if (!classValue) {
    return `class={${classListExpression}}`;
  }

  return `class={[${unwrapJsxExpression(classValue)}, ${classListExpression}]}`;
}

function buildRefAttribute(useDirectives: JsxAttribute[]): string {
  const refs = useDirectives.map((directive) => {
    const expression = unwrapJsxExpression(directive.value);
    return expression ? `${directive.name}(${expression})` : directive.name;
  });

  if (refs.length === 1) {
    const firstRef = refs[0];
    return `ref={${firstRef ?? ""}}`;
  }

  return `ref={[${refs.join(", ")}]}`;
}

function unwrapJsxExpression(value: string): string {
  const trimmedValue = value.trim();

  if (trimmedValue.startsWith("{") && trimmedValue.endsWith("}")) {
    return trimmedValue.slice(1, -1).trim();
  }

  return trimmedValue;
}

function collectDirectlyImportedRenameNames(source: string): Set<string> {
  const names = new Set<string>();

  replaceOutsideProtected(
    source,
    /import(?:\s+type)?\s*\{([\s\S]*?)\}\s*from\s*(["'])([^"']+)\2;?/g,
    (fullMatch: string, specifierText: string, _quote: string, modulePath: string) => {
      if (modulePath !== "solid-js" && modulePath !== "solid-js/store") {
        return fullMatch;
      }

      for (const specifier of splitSpecifiers(specifierText)) {
        const importedName = getImportedName(specifier);
        if (getLocalName(specifier) === importedName && (importSpecifierRenames[importedName] || callRenames[importedName])) {
          names.add(importedName);
        }
      }

      return fullMatch;
    },
  );

  return names;
}

function getLocalName(specifier: string): string {
  const body = stripTypePrefix(specifier).trim();
  const aliasMatch = /\bas\s+([$A-Z_a-z][$\w]*)$/.exec(body);
  return aliasMatch?.[1] ?? getImportedName(body);
}

type TextRange = {
  end: number;
  start: number;
};

function replaceOutsideProtected(source: string, pattern: RegExp, replacer: (...args: string[]) => string): string {
  const protectedRanges = getProtectedRanges(source);

  return source.replace(pattern, (...args: string[]) => {
    const fullMatch = args[0] ?? "";
    const offset = Number(args.at(-2));

    if (isProtectedIndex(protectedRanges, offset)) {
      return fullMatch;
    }

    return replacer(...args.slice(0, -2));
  });
}

function getProtectedRanges(source: string): TextRange[] {
  const ranges: TextRange[] = [];
  let index = 0;

  while (index < source.length) {
    const current = source[index];
    const next = source[index + 1];

    if (current === "/" && next === "/") {
      const end = source.indexOf("\n", index + 2);
      const rangeEnd = end === -1 ? source.length : end;
      ranges.push({ start: index, end: rangeEnd });
      index = rangeEnd;
      continue;
    }

    if (current === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      const rangeEnd = end === -1 ? source.length : end + 2;
      ranges.push({ start: index, end: rangeEnd });
      index = rangeEnd;
      continue;
    }

    if (current === '"' || current === "'" || current === "`") {
      const rangeEnd = readStringEnd(source, index, current);
      ranges.push({ start: index, end: rangeEnd });
      index = rangeEnd;
      continue;
    }

    index += 1;
  }

  return ranges;
}

function readStringEnd(source: string, start: number, quote: string): number {
  for (let index = start + 1; index < source.length; index += 1) {
    const current = source[index];
    const previous = source[index - 1];

    if (current === quote && previous !== "\\") {
      return index + 1;
    }
  }

  return source.length;
}

function isProtectedIndex(ranges: readonly TextRange[], index: number): boolean {
  return ranges.some((range) => index >= range.start && index < range.end);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default codemod;
