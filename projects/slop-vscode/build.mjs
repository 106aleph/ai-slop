// 1 つにまとめて、VS Code に入れられる .vsix を作る
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { strToU8, zipSync } from 'fflate';

const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'], logLevel: 'warning' };
await build({ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.cjs', platform: 'neutral', minify: true });
await build({ ...common, entryPoints: ['test/inside.ts'], outfile: 'dist/inside.cjs' });

const pack = JSON.parse(await readFile('package.json', 'utf8'));
const escape = (text) => text.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="ja" Id="${pack.name}" Version="${pack.version}" Publisher="${pack.publisher}"/>
    <DisplayName>${escape(pack.displayName)}</DisplayName>
    <Description xml:space="preserve">${escape(pack.description)}</Description>
    <Categories>${pack.categories.join(',')}</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${pack.engines.vscode}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui,workspace,web"/>
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
  </Assets>
</PackageManifest>
`;
const types = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".md" ContentType="text/markdown"/><Default Extension=".cjs" ContentType="application/javascript"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>
`;
// 入れる人に要らないものは、のぞいておく
const { scripts: _scripts, devDependencies: _dev, ...shipped } = pack;
await mkdir('dist', { recursive: true });
await writeFile('dist/slop-vscode.vsix', zipSync({
  '[Content_Types].xml': strToU8(types),
  'extension.vsixmanifest': strToU8(manifest),
  'extension/package.json': strToU8(JSON.stringify(shipped, null, 2)),
  'extension/README.md': new Uint8Array(await readFile('README.md')),
  'extension/dist/extension.cjs': new Uint8Array(await readFile('dist/extension.cjs')),
}));
