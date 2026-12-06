import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const root = dirname(fileURLToPath(import.meta.url));
const USAGE = [
  "使い方:",
  "  node build_model_markdown.mjs [--check]",
  "    business_flow.html・object_model.html の初期データから business_flow.md・object_model.md を生成する（--check は確認だけ）",
  "  node build_model_markdown.mjs --from <JSON> [--out <MD>]",
  "    業務フロー図・オブジェクトモデルの保存JSON（electron/datas/*.json、全タブをJSON保存）からMDを生成する",
  "    --out を省略すると、JSONと同じ場所に拡張子 .md で書く",
].join("\n");
// HTMLの初期データから生成し、リポジトリで管理するMD。--from の出力先にはしない
const HTML_OUTPUTS = ["business_flow.md", "object_model.md"];
const FLOW_FORMAT = "puzzles.business-sequence.workspace";
const OBJECT_FORMAT = "puzzles.object-model.workspace";
const FLOW_NOTE = "行は情報項目またはステータス、列は担当・外部の主体を表す。実線は作業の流れ・情報の受け渡し、点線は参照・帳票とのやりとり。矢印は接続元 → 接続先。接続の「文字」（分岐条件など）と「補足」は利用者が書いたもので、文字が空欄の接続の条件は記載されていない（推測で補わない）。配置は実行条件や権限を確定するものではない。";
const OBJECT_NOTE = "型はHTMLの保存形式の値で記載する。オブジェクトやコレクションを、そのままDBテーブルとはみなさない。";

function parseArgs(list) {
  const result = { check: false, from: null, out: null };
  for (let i = 0; i < list.length; i++) {
    const arg = list[i];
    const value = list[i + 1];
    if (arg === "--check" && !result.check) result.check = true;
    else if (arg === "--from" && !result.from && value && !value.startsWith("--")) result.from = list[++i];
    else if (arg === "--out" && !result.out && value && !value.startsWith("--")) result.out = list[++i];
    else return null;
  }
  if ((result.out && !result.from) || (result.check && result.from)) return null;
  return result;
}

function section(source, start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  if (startIndex < 0 || endIndex < 0) throw new Error(`HTMLの初期データ定義を確認してください: ${start} / ${end}`);
  return source.slice(startIndex, endIndex);
}

function cell(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\|/g, "&#124;").replace(/\r\n?|\n/g, "<br>");
}

function table(headers, rows) {
  return [headers, headers.map(() => "---"), ...rows].map(row => `| ${row.map(cell).join(" | ")} |`).join("\n");
}

// 配列であることを確かめる（保存JSONの欠けや形式違いを、黙って空として扱わない）
function list(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label}: 配列ではありません`);
  return value;
}

function identified(items, label) {
  const result = new Map();
  for (const item of items) {
    if (!item || typeof item !== "object") throw new Error(`${label}: 要素が不正です`);
    if (!item.id || result.has(item.id)) throw new Error(`${label}: IDが空か重複しています: ${item.id}`);
    result.set(item.id, item);
  }
  return result;
}

function required(items, id, label) {
  const item = items.get(id);
  if (!item) throw new Error(`${label}: 参照先がありません: ${id}`);
  return item;
}

// ===== 業務フロー =====

function flowMarkdown(html) {
  const source = section(html, "    const SAMPLE =", "    const EMPTY =");
  const flows = runInNewContext(`${source}\n[{id:"sample",data:SAMPLE()},{id:REQUESTED_INVOICE_TAB,data:REQUESTED_INVOICE_FLOW},{id:REQUESTED_INVOICE_INFORMATION_TAB,data:invoiceInformationFlow()}]`, {}, { timeout: 1000 });
  return renderFlows(flows, [
    "# 業務フロー：請求書の発行",
    "`business_flow.html` の初期データから `node build_model_markdown.mjs` で生成。直接編集せず、HTMLを更新して再生成する。ブラウザ内だけの保存・編集内容は含まない。",
    FLOW_NOTE,
  ], index => ({
    suffix: index === 0 ? "（初期サンプル）" : index === 1 ? "（状態別の行）" : "",
    idNote: index === 0 ? "（この文書での識別名。実際の初期タブIDは起動時に生成）" : "",
  }));
}

// flows：[{ id, data }]。tabInfo(index) で見出しの後ろの文字と、対象IDの注記を付ける
function renderFlows(flows, header, tabInfo = () => ({ suffix: "", idNote: "" })) {
  const output = [...header];
  for (const [index, { id, data }] of flows.entries()) {
    const tab = `タブ ${id}`;
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${tab}: 図のデータがありません`);
    const rows = identified(list(data.rows, `${tab} の行`), "行");
    const roles = identified(list(data.roles, `${tab} の担当`), "担当");
    const objects = identified(list(data.objects, `${tab} の作業・帳票`), "作業・帳票");
    identified(list(data.edges, `${tab} の接続`), "接続");
    for (const object of data.objects) {
      if (object.placement) {
        required(rows, object.placement.row, object.id);
        required(roles, object.placement.col, object.id);
      }
    }
    const objectName = objectId => `${required(objects, objectId, "接続").label} [${objectId}]`;
    const { suffix, idNote } = tabInfo(index);
    output.push(
      `## ${index + 1}. ${cell(data.title)}${suffix}`,
      `対象ID：\`${id}\`${idNote}`,
      `行のタイトル：${cell(data.axisTitles?.rows || "情報項目／ステータス")} ／ 列のタイトル：${cell(data.axisTitles?.roles || "みるもの（担当・外部）")}`,
      "### 情報項目／ステータス（行）",
      table(["ID", "名前", "備考"], data.rows.map(row => [row.id, row.name, row.remark])),
      "### 担当・外部（列）",
      table(["ID", "名前"], data.roles.map(role => [role.id, role.name])),
      "### 作業・帳票",
      table(["ID", "名前", "種類", "補足", "行ID", "担当・外部ID", "配置状態"], data.objects.map(object => [object.id, object.label, object.type === "doc" ? "帳票・外部資料" : "作業", object.note, object.placement?.row, object.placement?.col, object.placement ? "配置済み" : "未配置"])),
      "### 接続",
      table(["ID", "接続元", "接続先", "文字", "補足", "意味", "描画経路"], data.edges.map(edge => [edge.id, objectName(edge.from), objectName(edge.to), String(edge.label ?? "").trim(), String(edge.note ?? "").trim(), edge.style === "dashed" ? "参照・帳票とのやりとり（点線）" : "作業の流れ・情報の受け渡し（実線）", edge.route])),
    );
  }
  return output.join("\n\n") + "\n";
}

// ===== オブジェクトモデル =====

function objectKinds(html) {
  return runInNewContext(`${section(html, "    const OBJECT_KINDS =", "    const TYPES =")}\nOBJECT_KINDS`, {}, { timeout: 1000 });
}

function objectMarkdown(html) {
  let nextId = 0;
  const source = section(html, "    const item =", "    function normalizeProperty(");
  const model = runInNewContext(`${source}\nsample()`, { uid: () => `sample-${String(++nextId).padStart(3, "0")}` }, { timeout: 1000 });
  return [
    "# オブジェクトモデル",
    "`object_model.html` の初期データから `node build_model_markdown.mjs` で生成。直接編集せず、HTMLを更新して再生成する。ブラウザ内だけの保存・編集内容は含まない。",
    "IDは再生成による不要な差分を避けるため、この文書用に生成順で固定した識別名。ブラウザ上のIDとは異なり、初期データの構成変更で変わる場合がある。" + OBJECT_NOTE,
    ...objectSections(model, objectKinds(html), 2),
  ].join("\n\n") + "\n";
}

// model：{ objects, collections }。level は「オブジェクト一覧」「コレクション」の見出しの階層
function objectSections(model, kinds, level) {
  const heading = depth => "#".repeat(depth);
  if (!model || typeof model !== "object" || Array.isArray(model)) throw new Error("モデルのデータがありません");
  list(model.objects, "オブジェクト");
  list(model.collections, "コレクション");
  for (const object of model.objects) {
    if (!object || typeof object !== "object") throw new Error("オブジェクト: 要素が不正です");
    if (!Object.hasOwn(kinds, object.kind || "undecided")) throw new Error(`${object.id}: オブジェクトの種別が不正です`);
    list(object.props, `${object.id} のプロパティ`);
    list(object.methods, `${object.id} の操作`);
  }
  for (const collection of model.collections) {
    if (!collection || typeof collection !== "object") throw new Error("コレクション: 要素が不正です");
    for (const [key, name] of [["sources", "元のオブジェクト"], ["columns", "表示項目"], ["methods", "一覧の操作"], ["itemMethods", "1件の操作"]]) list(collection[key], `${collection.id} の${name}`);
  }
  const objects = identified(model.objects, "オブジェクト");
  identified([...model.objects, ...model.objects.flatMap(object => [...object.props, ...object.methods]), ...model.collections, ...model.collections.flatMap(collection => [...collection.methods, ...collection.itemMethods])], "モデル要素");
  const properties = new Map(model.objects.flatMap(object => object.props.map(property => [property.id, { object, property }])));
  const output = [
    `${heading(level)} オブジェクト一覧`,
    table(["ID", "名前", "種別", "識別子の定義", "説明"], model.objects.map(object => [object.id, object.name, kinds[object.kind || "undecided"], object.identifier || "未定義", object.desc])),
  ];
  for (const object of model.objects) {
    output.push(
      `${heading(level + 1)} ${cell(object.name)} [${object.id}]`,
      table(["プロパティID", "名前", "型", "参照先", "Enum候補（保存値＝表示名）", "初期値"], object.props.map(property => [property.id, property.name, property.type, property.ref ? `${required(objects, property.ref, property.id).name} [${property.ref}]` : "", (property.enumValues || []).map(value => `${value.value}＝${value.label}`).join("、"), property.defaultValue])),
      "操作：\n\n" + table(["ID", "名前"], object.methods.map(method => [method.id, method.name])),
    );
  }
  output.push(`${heading(level)} コレクション`);
  for (const collection of model.collections) {
    output.push(
      `${heading(level + 1)} ${cell(collection.name)} [${collection.id}]`,
      `説明：${cell(collection.desc) || "記載なし"}`,
      "元のオブジェクト：" + collection.sources.map(id => `${cell(required(objects, id, collection.id).name)} [${id}]`).join("、"),
      table(["表示順", "プロパティID", "オブジェクト", "項目名"], collection.columns.map((id, index) => {
        const { object, property } = required(properties, id, collection.id);
        if (!collection.sources.includes(object.id)) throw new Error(`${collection.id}: 表示項目が元のオブジェクトに含まれません: ${id}`);
        return [index + 1, id, object.name, property.name];
      })),
      "一覧の操作：\n\n" + table(["ID", "名前"], collection.methods.map(method => [method.id, method.name])),
      "1件の操作：\n\n" + table(["ID", "名前"], collection.itemMethods.map(method => [method.id, method.name])),
    );
  }
  return output;
}

// ===== 保存JSONからの生成（--from） =====

// 保存JSONの形式（全タブをJSON保存と同じ）を確かめ、タブの一覧を返す
function workspaceTabs(raw) {
  if (raw.version !== 1) throw new Error(`対応していない版です（version: ${raw.version}）`);
  const tabs = list(raw.tabs, "タブ");
  if (!tabs.length) throw new Error("タブがありません");
  identified(tabs, "タブ");
  return tabs;
}

function jsonMarkdown(raw, sourceLabel) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("JSONの形式が正しくありません");
  const generated = `\`${sourceLabel}\` から \`node build_model_markdown.mjs --from\` で生成。直接編集せず、元のJSONを更新して再生成する。`;
  if (raw.format === FLOW_FORMAT) {
    const tabs = workspaceTabs(raw);
    return renderFlows(tabs.map(tab => ({ id: tab.id, data: tab.data })), ["# 業務フロー", generated, FLOW_NOTE]);
  }
  if (raw.format === OBJECT_FORMAT) {
    const tabs = workspaceTabs(raw);
    const kinds = objectKinds(readFileSync(join(root, "object_model.html"), "utf8"));
    const output = ["# オブジェクトモデル", generated, "IDは保存JSONのID（ブラウザ・デスクトップ版の画面と同じ）。" + OBJECT_NOTE];
    for (const [index, tab] of tabs.entries()) {
      output.push(`## ${index + 1}. ${cell(tab.name || "無題")}`, `対象ID：\`${tab.id}\``, ...objectSections(tab.data, kinds, 3));
    }
    return output.join("\n\n") + "\n";
  }
  throw new Error(`対応していないJSONです（format: ${raw.format ?? "なし"}）。業務フロー図・オブジェクトモデルの「全タブをJSON保存」の形式（${FLOW_FORMAT}・${OBJECT_FORMAT}）を指定してください。`);
}

// MDに書く入力元の名前。リポジトリ内ならリポジトリからの相対パス、外ならファイル名だけ（手元のパスを残さない）
function sourceName(path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel.split(sep).join("/") : basename(path);
}

function buildFromJson(from, out) {
  const input = resolve(from);
  const output = resolve(out || join(dirname(input), basename(input, extname(input)) + ".md"));
  if (output === input) throw new Error("出力先が入力JSONと同じです。--out で別のファイルを指定してください。");
  if (HTML_OUTPUTS.some(name => output === join(root, name))) throw new Error(`${relative(root, output)} はHTMLの初期データから生成するMDです。--out で別のファイルを指定してください。`);
  let raw;
  try {
    raw = JSON.parse(readFileSync(input, "utf8"));
  } catch (error) {
    throw new Error(`${from}: 読み込めません（${error.code === "ENOENT" ? "ファイルがありません" : "JSONとして読めません"}）`);
  }
  const markdown = jsonMarkdown(raw, sourceName(input));
  writeFileSync(output, markdown);
  const shown = relative(process.cwd(), output);
  console.log(`${shown && !shown.startsWith("..") ? shown : output}: 生成しました。`);
}

// ===== HTMLの初期データからの生成 =====

function buildFromHtml(check) {
  const outputs = [
    ["business_flow.md", flowMarkdown(readFileSync(join(root, "business_flow.html"), "utf8"))],
    ["object_model.md", objectMarkdown(readFileSync(join(root, "object_model.html"), "utf8"))],
  ];
  for (const [name, expected] of outputs) {
    const path = join(root, name);
    const current = existsSync(path) ? readFileSync(path, "utf8") : null;
    if (current === expected) {
      console.log(`${name}: 最新です。`);
    } else if (check) {
      console.error(`${name}: 更新が必要です。node build_model_markdown.mjs を実行してください。`);
      process.exitCode = 1;
    } else {
      writeFileSync(path, expected);
      console.log(`${name}: 生成しました。`);
    }
  }
}

const args = parseArgs(process.argv.slice(2));
if (!args) {
  console.error(USAGE);
  process.exit(1);
}
try {
  if (args.from) buildFromJson(args.from, args.out);
  else buildFromHtml(args.check);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
