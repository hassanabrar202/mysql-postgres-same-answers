# Same rows, different answers: MySQL to PostgreSQL

A move from MySQL to PostgreSQL is often checked with row counts and checksums. Both can be perfect while the new database answers the same questions differently.

This test copies made-up property records from MySQL 8.0 to PostgreSQL 17, proves the copy is complete, then asks both databases the same things.

| Question | MySQL | PostgreSQL |
|---|---|---|
| Find every record for `Smith, John` | 3 records | 1 |
| Find `Garcia, Ana`, stored once as `García, Ana` | 2 records | 0 |
| Names that start with `smith` | 3 records | 1 |
| How many different owners? | 3 | 6 |
| Find a parcel number that was typed with a space at the end | 1 record | 0 |
| First three records by release date | empty dates first | empty dates last |
| Second login with the same email in small letters | refused | accepted |

The parcel row uses MySQL's older `utf8mb4_general_ci` collation. MySQL 8.0's default behaves like PostgreSQL there.

No error appears for any of them. These are known differences, not bugs: MySQL's default text comparison ignores capitals and accents, and PostgreSQL's does not. PostgreSQL also puts empty values last when it sorts upwards.

## Run it

Needs Docker and Node.js 20 or newer.

```
npm install
docker compose up -d --wait
npm test
docker compose down -v
```

Every line in the table is an assertion in `check.mjs`. If a result changes, the test fails.

## The repair it tests

A PostgreSQL collation that ignores capitals and accents on the columns people search by, `ilike` with `collate "C"` for the start of a name, spaces trimmed during the copy, and `nulls first` where the order matters. After it, all seven give MySQL's answer.

## What it does not cover

- `ilike` ignores capitals, not accents. A search by the start of a name needs one more step for `García`.
- This kind of collation can't be used with `like` before PostgreSQL 18, and its speed on large tables was not measured.
- Your tables may use other MySQL collations. Check each column: the answers depend on it.
- Dates like `0000-00-00`, number types, time zones and stored procedures are not tested here.
- The data is made up. This has not been run on a real title or property system.

Built by Hassan Abrar, [Keplaris](https://keplaris.com/services/senior-engineer). MIT licence.
