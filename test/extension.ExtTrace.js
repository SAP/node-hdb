// Copyright 2013 SAP AG.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
// http: //www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND,
// either express or implied. See the License for the specific
// language governing permissions and limitations under the License.
'use strict';

var hanaOpenTel = require('../extension/OpenTelemetry');

describe('Extension', function () {
  describe('OpenTelemetry', function () {
    it('sanitize SQL strings', function () {
        // an array of [sql strings, expected sanitized strings] to test sanitizeSQL function
        const testSQLs = [
            ["SELECT * FROM users WHERE users.name = 'O''Reilly' AND age > 30 -- This is a comment with a 'literal string'",
                "SELECT * FROM users WHERE users.name = ? AND age > ? "],
            ["/* Multi-line \n comment */ SELECT id, salary FROM employees WHERE salary >= 50000.00;",
                " SELECT id, salary FROM employees WHERE salary >= ?;"],
            ["SELECT N'-- Not a comment £', '\n' FROM DUMMY;", // comment inside string
                "SELECT ?, ? FROM DUMMY;"],
            ['SELECT "Column "" -- /* Name ", "Value */" FROM T ORDER BY 1;', // comment and double quote inside identifier
                'SELECT "Column "" -- /* Name ", "Value */" FROM T ORDER BY ?;'],
            ['SELECT "Column \' Name£ ", "Value \'" FROM T ORDER BY 1;', // single quote inside identifier
                'SELECT "Column \' Name£ ", "Value \'" FROM T ORDER BY ?;'],
            ["SELECT 1--1 \n FROM DUMMY WHERE TRUE<>FALSE", // -- is comment
                "SELECT ?\n FROM DUMMY WHERE ?<>?"],
            ["INSERT INTO orders (product1_id2, quantity) VALUES (123, 2)",
                "INSERT INTO orders (product1_id2, quantity) VALUES (?, ?)"],
            ["UPDATE accounts SET balance = balance - 100.50 WHERE account_id = 456",
                "UPDATE accounts SET balance = balance - ? WHERE account_id = ?"],
            ["DELETE FROM sessions WHERE last_active < DATE'2023-01-01' OR need_delete = true",
                "DELETE FROM sessions WHERE last_active < ? OR need_delete = ?"],
            ["SELECT * FROM logs WHERE message LIKE '%error%' /* filter errors */",
                "SELECT * FROM logs WHERE message LIKE ? "],
            ["SELECT 1,* FROM table WHERE column = ?;", // should return as is since already has ?
                "SELECT 1,* FROM table WHERE column = ?;"],
            // unterminated tokens
            ["SELECT 1 /* unterminated comment",
                "SELECT ? "],
            ["SELECT 'unterminated string ", // this "*/" is here to help VisualCode context sensitive highlighting
                "SELECT ?"],
            ['SELECT "unterminated identifier',
                'SELECT "unterminated identifier'],
            // test literal strings with type prefixes
            ["SELECT * FROM table WHERE col1 = N'string' AND col2 = x'a1b2' AND col3 = DATe'2023-01-01' AND col4 = TIME'12:34:56' AND col5 = timeStamp'2023-01-01 12:34:56';",
                "SELECT * FROM table WHERE col1 = ? AND col2 = ? AND col3 = ? AND col4 = ? AND col5 = ?;"],
            ["SELECT * FROM table WHERE col1 = N 'string' AND col#2 = ex'a1b2' AND col3 = DATEnot'2023-01-01' AND col4 = TIM'12:34:56' AND col5 = TIMESTAMP '2023-01-01 12:34:56';", // full of syntax errors
                "SELECT * FROM table WHERE col1 = N ? AND col#2 = ex? AND col3 = DATEnot? AND col4 = TIM? AND col5 = TIMESTAMP ?;"],
            // nothing to sanitize
            ["SELECT * FROM T",
                "SELECT * FROM T"],
            // test different tokens at the very beginning of the string (these are syntax errors)
            ["'string' SELECT * FROM T WHERE col = 'äfoo'",
                "? SELECT * FROM T WHERE col = ?"],
            ["x'34BC' SELECT * FROM T WHERE col = TIMESTAMP'2023-01-01 12:34:56'",
                "? SELECT * FROM T WHERE col = ?"],
            ['"string" SELECT 1 FROM T where 1 = "colä"',
                '"string" SELECT ? FROM T where ? = "colä"'],
            ['FALSE SELECT 1 FROM T',
                '? SELECT ? FROM T'],
            ['-1 SELECT 1 FROM T',
                '? SELECT ? FROM T'],
            ['',
                ''],
            // test truncation of long sql: output >= 1000 (truncation after token)
            [`INSERT INTO T2 SELECT 1${(`,${"a".repeat(100)}`).repeat(11)},2 FROM T1`,
                `INSERT INTO T2 SELECT ?${(`,${"a".repeat(100)}`).repeat(10)}…`],
            // test truncation of long sql: input >= 10,000 (truncation after token)
            [`INSERT INTO T2 VALUES(1${(`,'${"a".repeat(1000)}'`).repeat(11)},2)`,
                `INSERT INTO T2 VALUES(?${",?".repeat(10)}…`],
            // test strings with all number formats
            ["SELECT * FROM numbers1 WHERE val1 = 123 AND val2 = -45.67 AND val3 = .89 AND val4 = 0 -0.1 AND val5 = 1.23E4 AND val6more = 5.67e-8 AND val7=0x0129aBcF AND val8=0x AND VAL9=0y32;",
                "SELECT * FROM numbers1 WHERE val1 = ? AND val2 = ? AND val3 = ? AND val4 = ? -? AND val5 = ? AND val6more = ? AND val7=? AND val8=?x AND VAL9=?y32;"],
            ["SELECT 1- -1 FROM DUMMY", // - - is minus negative
                "SELECT ?- ? FROM DUMMY"],
            ["SELECT 2+-3 FROM DUMMY", // +- is plus negative: -3 should be replaced with ?
                "SELECT ?+? FROM DUMMY"],
            // test literal strings with all number formats with no whitespace between operators.
            ['SELECT * FROM table WHERE "col 1"=123 AND col2=45.67 OR col3=.89+0.1-1.23E4*5.67e-8/(.100E-321)',
                'SELECT * FROM table WHERE "col 1"=? AND col2=? OR col3=?+?-?*?/(?)'],
            // test -<number> should be treated as a negative number (-<number> should be replaced with ?)
            ["SELECT *, 'a'||-3 FROM table WHERE AND col2< -3 AND col3- -2=-3 AND -3 = col4 or -3 > -3-(-4) and NOT -3 >0",
                "SELECT *, ?||? FROM table WHERE AND col2< ? AND col3- ?=? AND ? = col4 or ? > ?-(?) and NOT ? >?"],
            ['SELECT -5,-5, CASE -6 WHEN -6 THEN -6 ELSE -6 END WHERE-6 BETWEEN -6 AND -3',
                'SELECT ?,?, CASE ? WHEN ? THEN ? ELSE ? END WHERE? BETWEEN ? AND ?'],
            ['CREATE TABLE T (COL INT DEFAULT -6)',
                'CREATE TABLE T (COL INT DEFAULT ?)'],
            // test -<number> should be treated as subtract <number) (-<number> should be replaced with -?)
            ['SELECT 1-11, (1+2) -12, col#2-13, "col4" -14 FROM T',
                'SELECT ?-?, (?+?) -?, col#2-?, "col4" -? FROM T'],
            // test +<number> should be treated as a positive number (+<number> should be replaced with ?)
            ["SELECT *, 'a'||+3 FROM table WHERE AND col2< +3 AND col3+ +2=+3 AND +3 = col4 or +3 > +3+(+4) and NOT +3 >0",
                "SELECT *, ?||? FROM table WHERE AND col2< ? AND col3+ ?=? AND ? = col4 or ? > ?+(?) and NOT ? >?"],
            ['SELECT +5,+5, CASE +6 WHEN +6 THEN +6 ELSE +6 END WHERE+6 BETWEEN +6 AND +3',
                'SELECT ?,?, CASE ? WHEN ? THEN ? ELSE ? END WHERE? BETWEEN ? AND ?'],
            ['CREATE TABLE T (COL INT DEFAULT +6)',
                'CREATE TABLE T (COL INT DEFAULT ?)'],
            // test +<number> should be treated as add <number) (+<number> should be replaced with +?)
            ['SELECT 1+11, (1+2) +12, col2+13, "col4" +14 FROM T',
                'SELECT ?+?, (?+?) +?, col2+?, "col4" +? FROM T'],
        ];
        let tested = 0;
        let failed = 0;
        for(let i = 0; i < testSQLs.length; i++) {
            const sanitized = hanaOpenTel.sanitizeSQL(testSQLs[i][0]);
            const gotExpected = (sanitized === testSQLs[i][1]);
            if(!gotExpected) {
                console.log(`Original: "${testSQLs[i][0]}"`);
                console.log(`Expected: "${testSQLs[i][1]}"`);
                console.log(`Got     : "${sanitized}"`);
                failed++;
            }
            tested++;
        }
        console.log(`          Sanitize sql ran: ${tested} (of those ${failed} failed)`);
        tested.should.equal(testSQLs.length);
        failed.should.equal(0);
    });
  });

});
