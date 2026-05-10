import type { Codemod } from "codemod:ast-grep";
import type JS from "codemod:ast-grep/langs/javascript";
import type TS from "codemod:ast-grep/langs/typescript";
import type TSX from "codemod:ast-grep/langs/tsx";

type JSOrTS = JS | TS | TSX;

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

const codemod: Codemod<JSOrTS> = async (root) => {
  let source = root.source();

  source = replaceModuleLiterals(source);
  source = updateNamedImports(source);
  source = renameCalls(source);
  source = updateJsx(source);
  source = updateSolidDirectives(source);

  return source;
};

function replaceModuleLiterals(source: string): string {
  let nextSource = source;

  for (const [from, to] of Object.entries(moduleRenames)) {
    nextSource = nextSource.replace(new RegExp(`(["'])${escapeRegExp(from)}\\1`, "g"), `$1${to}$1`);
  }

  return nextSource;
}

function updateNamedImports(source: string): string {
  return source.replace(
    /import(\s+type)?\s*\{([\s\S]*?)\}\s*from\s*(["'])([^"']+)\3;?/g,
    (fullMatch: string, typeKeyword: string | undefined, specifierText: string, quote: string, modulePath: string) => {
      const nextModulePath = moduleRenames[modulePath] ?? modulePath;
      const specifiers = splitSpecifiers(specifierText).map(renameImportSpecifier);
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

      return imports.length > 0 ? imports.join("\n") : fullMatch;
    },
  );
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

function renameCalls(source: string): string {
  let nextSource = source;

  for (const [from, to] of Object.entries(callRenames)) {
    nextSource = nextSource.replace(new RegExp(`\\b${escapeRegExp(from)}\\s*\\(`, "g"), `${to}(`);
  }

  return nextSource;
}

function updateJsx(source: string): string {
  let nextSource = source;

  nextSource = renameJsxTag(nextSource, "SuspenseList", "Reveal");
  nextSource = renameJsxTag(nextSource, "Suspense", "Loading");
  nextSource = renameJsxTag(nextSource, "ErrorBoundary", "Errored");
  nextSource = replaceIndexTags(nextSource);
  nextSource = replaceContextProviderTags(nextSource);
  nextSource = updateRevealProps(nextSource);
  nextSource = updateIndexChildAccessors(nextSource);

  return nextSource;
}

function renameJsxTag(source: string, from: string, to: string): string {
  return source.replace(new RegExp(`(<\\/?)${escapeRegExp(from)}(?=[\\s>/])`, "g"), `$1${to}`);
}

function replaceIndexTags(source: string): string {
  return source
    .replace(/<Index(?=[\s>])([^>]*)>/g, (fullMatch: string, attributes: string) => {
      if (attributes.includes("keyed=")) {
        return fullMatch.replace("<Index", "<For");
      }

      return `<For${attributes} keyed={false}>`;
    })
    .replace(/<\/Index>/g, "</For>");
}

function replaceContextProviderTags(source: string): string {
  return source
    .replace(/<([$A-Z_a-z][$\w]*)\.Provider(?=[\s>/])/g, "<$1")
    .replace(/<\/([$A-Z_a-z][$\w]*)\.Provider>/g, "</$1>");
}

function updateRevealProps(source: string): string {
  return source
    .replace(/\s+revealOrder=(["'])together\1/g, ' order="together"')
    .replace(/\s+revealOrder=(["'])forwards\1/g, "")
    .replace(/\s+tail=(["'])collapsed\1/g, " collapsed");
}

function updateIndexChildAccessors(source: string): string {
  return source.replace(
    /(<For\b[^>]*\bkeyed=\{false\}[^>]*>\s*\{\s*\([$A-Z_a-z][$\w]*\s*,\s*([$A-Z_a-z][$\w]*)\)\s*=>)([\s\S]*?)(\}\s*<\/For>)/g,
    (_fullMatch: string, start: string, indexName: string, body: string, end: string) => {
      const indexExpression = new RegExp(`\\{\\s*${escapeRegExp(indexName)}\\s*\\}`, "g");
      return `${start}${body.replace(indexExpression, `{${indexName}()}`)}${end}`;
    },
  );
}

function updateSolidDirectives(source: string): string {
  return source.replace(/<([$A-Z_a-z][$\w.:-]*)([^<>]*?)>/g, (fullMatch: string, tagName: string, attributes: string) => {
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default codemod;
