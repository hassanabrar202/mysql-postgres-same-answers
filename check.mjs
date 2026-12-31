// Moves made-up title records from MySQL to PostgreSQL, proves the copy is perfect,
// then asks both databases the same questions. Every claim is an assertion.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import mysql from "mysql2/promise";
import pg from "pg";

const my = await mysql.createConnection({ host: "127.0.0.1", port: 33306, user: "root", password: "demo", database: "demo", multipleStatements: true, charset: "utf8mb4" });
const db = new pg.Client({ host: "127.0.0.1", port: 54329, user: "postgres", password: "demo", database: "demo" });
await db.connect();

const owners = [
  [1, "SMITH, JOHN", "12-044", "2019-03-01"],
  [2, "Smith, John", "12-101", null],
  [3, "smith, john", "17-009", "2021-07-15"],
  [4, "García, Ana", "03-220", "2020-01-10"],
  [5, "GARCIA, ANA", "03-221", null],
  [6, "Doe, Jane", "08-500", "2018-05-05"],
];
const parcels = [[1, "12-044"], [2, "12-101 "], [3, "17-009"]]; // one was typed with a space at the end
const logins = [[1, "Ana@Example.com"], [2, "john@example.com"]];

await my.query(`
  drop table if exists owners, parcels, logins;
  create table owners  (id int primary key, name varchar(80) not null, parcel varchar(20) not null, released date) default charset utf8mb4 collate utf8mb4_0900_ai_ci;
  create table parcels (id int primary key, parcel varchar(20) not null) default charset utf8mb4 collate utf8mb4_general_ci;
  create table logins  (id int primary key, email varchar(80) not null unique) default charset utf8mb4 collate utf8mb4_0900_ai_ci;`);
await my.query("insert into owners values ?", [owners]);
await my.query("insert into parcels values ?", [parcels]);
await my.query("insert into logins values ?", [logins]);

await db.query(`
  drop table if exists owners, parcels, logins;
  create table owners  (id int primary key, name varchar(80) not null, parcel varchar(20) not null, released date);
  create table parcels (id int primary key, parcel varchar(20) not null);
  create table logins  (id int primary key, email varchar(80) not null unique);`);

// The copy reads from MySQL and writes to PostgreSQL, as a real one would.
const columns = { owners: ["id", "name", "parcel", "released"], parcels: ["id", "parcel"], logins: ["id", "email"] };
const asText = (table, c) => (c === "released" ? `cast(${c} as char(10)) as ${c}` : c);
for (const [table, cols] of Object.entries(columns)) {
  const [rows] = await my.query(`select ${cols.map((c) => asText(table, c)).join(",")} from ${table}`);
  for (const r of rows) await db.query(`insert into ${table} values (${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((c) => r[c]));
}

const ask = {
  mysql: async (sql) => (await my.query({ sql, rowsAsArray: true }))[0].map((r) => r.map((v) => (v === null ? null : String(v)))),
  postgres: async (sql) => (await db.query({ text: sql, rowMode: "array" })).rows.map((r) => r.map((v) => (v === null ? null : String(v)))),
};
const checksum = (rows) => createHash("sha256").update(JSON.stringify(rows)).digest("hex");

console.log("1. Is the copy complete?\n");
for (const [table, cols] of Object.entries(columns)) {
  const sql = `select ${cols.map((c) => asText(table, c)).join(",")} from ${table} order by id`;
  const a = await ask.mysql(sql), b = await ask.postgres(sql);
  assert.equal(a.length, b.length);
  assert.equal(checksum(a), checksum(b));
  console.log(`   ${table.padEnd(8)} rows ${a.length} = ${b.length}   checksum ${checksum(a).slice(0, 12)} = ${checksum(b).slice(0, 12)}`);
}

const questions = [
  { ask: "Find every record for this owner", sql: "select id from owners where name = 'Smith, John' order by id", want: ["1,2,3", "2"] },
  { ask: "Find the owner without the accent", sql: "select id from owners where name = 'Garcia, Ana' order by id", want: ["4,5", ""] },
  { ask: "Search by the start of a name", sql: "select id from owners where name like 'smith%' order by id", want: ["1,2,3", "3"] },
  { ask: "How many different owners are there?", sql: "select count(distinct name) from owners", want: ["3", "6"] },
  { ask: "Look up a parcel typed with a space at the end", sql: "select id from parcels where parcel = '12-101'", want: ["2", ""] },
  { ask: "First three records by release date", sql: "select id from owners order by released, id limit 3", want: ["2,5,6", "6,1,4"] },
];
const flat = (rows) => rows.map((r) => r[0]).join(",");

console.log("\n2. Do both give the same answer to the same query?\n");
for (const q of questions) {
  const a = flat(await ask.mysql(q.sql)), b = flat(await ask.postgres(q.sql));
  assert.deepEqual([a, b], q.want, q.ask);
  console.log(`   ${a === b ? "same     " : "DIFFERENT"} ${q.ask}\n             MySQL: ${a || "nothing"}   PostgreSQL: ${b || "nothing"}`);
}

const second = "insert into logins values (3, 'ana@example.com')";
await assert.rejects(my.query(second), /Duplicate entry/);
await db.query(second);
await db.query("delete from logins where id = 3");
console.log("   DIFFERENT Add a second login with the same email in small letters\n             MySQL: refused   PostgreSQL: accepted");

console.log("\n3. After the repair\n");
await db.query(`
  create collation if not exists same_as_mysql (provider = icu, locale = 'und-u-ks-level1', deterministic = false);
  alter table owners alter column name  type varchar(80) collate same_as_mysql;
  alter table logins alter column email type varchar(80) collate same_as_mysql;
  update parcels set parcel = rtrim(parcel);`);
const repaired = questions.map((q) => ({ ...q }));
repaired[2].sql = `select id from owners where name collate "C" ilike 'smith%' order by id`;
repaired[5].sql = "select id from owners order by released nulls first, id limit 3";
for (const [i, q] of repaired.entries()) {
  const b = flat(await ask.postgres(q.sql));
  assert.equal(b, questions[i].want[0], q.ask);
  console.log(`   same      ${q.ask}`);
}
await assert.rejects(db.query(second), /duplicate key/);
console.log("   same      Add a second login with the same email in small letters");
await my.end(); await db.end();
