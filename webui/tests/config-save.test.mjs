import assert from "node:assert/strict";
import test from "node:test";
import { fromDraft, toDraft } from "../src/pages/rules/draft.ts";
import { hotPatch, readHot } from "../src/pages/settings/hot-config.ts";
import { getNestedValue, setNestedValue } from "../src/pages/settings/global-config.ts";

const catalog = { drivers: {}, platforms: [] };
const rule = { type: "connect", channels: { a: { chat_id: "1" }, b: { chat_id: "2" } } };

test("channel drafts keep only the chosen QQ ID and default Yunhu to group", () => {
  const platforms = [
    { platform: "qq", channel_fields: [
      { key: "group_id", choice: { en: "Group" } },
      { key: "user_id", choice: { en: "Private" } },
    ] },
    { platform: "yunhu", channel_fields: [
      { key: "chat_id", required: true },
      { key: "chat_type", enum: ["group", "user"], default: "group" },
    ] },
  ];
  const drivers = { a: { platform: "qq" }, b: { platform: "yunhu" } };
  const channels = { a: { user_id: "123" }, b: { chat_id: "456" } };
  const draft = toDraft({ ...rule, channels }, { drivers, platforms });
  assert.deepEqual(draft.channels[0].fields, [{ key: "user_id", value: "123" }]);
  draft.channels[0].fields[0] = { key: "group_id", value: "789" };
  assert.deepEqual(fromDraft(draft).channels, {
    a: { group_id: "789" }, b: { chat_id: "456", chat_type: "group" },
  });
});

test("channel edits preserve literal commas and whitespace in match lists", () => {
  const match = {
    keywords: ["a,b", " x "],
    users: { include: ["a,b"], exclude: ["c\\d,e"] },
  };
  const draft = toDraft({ ...rule, match }, catalog);
  draft.channels[0].fields[0].value = "3";
  assert.deepEqual(fromDraft(draft).match, match);
  draft.exclude += ", f";
  assert.deepEqual(fromDraft(draft).match.users.exclude, ["c\\d,e", "f"]);
});

test("existing rules inherit message formatting until explicitly edited", () => {
  const draft = toDraft(rule, catalog);
  assert.equal(fromDraft(draft).msg, undefined);
  draft.msg.msg_format = "{msg}";
  assert.deepEqual(fromDraft(draft).msg, { msg_format: "{msg}" });
});

test("hot config follows backend boolean coercion and sends only changed fields", () => {
  const values = readHot({ global: {
    strict_echo_match: "false", fuzzy_mention_match: "YES",
    mention_notify_control: "0", sanitize_nickname: "false",
  } });
  assert.equal(values.strict_echo_match, false);
  assert.equal(values.fuzzy_mention_match, true);
  assert.equal(values.mention_notify_control, false);
  assert.equal(values.sanitize_nickname, false);
  assert.deepEqual(hotPatch(values, { ...values, command_prefix: " abc " }), { command_prefix: "abc" });
  assert.deepEqual(hotPatch(values, { ...values, send_timeout: "3" }), { send_timeout: 3 });
});


test("nested global helpers read and write dotted paths without mutating siblings", () => {
  const source = { log: { level: "INFO" }, plugins: { admin: { enable: true } } };
  assert.equal(getNestedValue(source, "log.level"), "INFO");
  const next = structuredClone(source);
  setNestedValue(next, "plugins.admin.password", "secret");
  assert.deepEqual(next.plugins.admin, { enable: true, password: "secret" });
  assert.equal(getNestedValue(next, "missing.path"), undefined);
});
