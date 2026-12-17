// Copyright 2026 SAP AG.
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
"use strict";

const assert = require("assert");
const hdb = require("../../lib");
const db = require("../db")();
const RemoteDB = require("../db/RemoteDB");
const getOptions = require("../db").getOptions;
const common = require("../../lib/protocol/common");

const describeRemoteDB = db instanceof RemoteDB ? describe : describe.skip;

// Maps ClientDistributionMode enum values to M_CONNECTIONS.CLIENT_DISTRIBUTION_MODE
const DIST_MODE_STRING = {
  [common.ClientDistributionMode.OFF]: "OFF",
  [common.ClientDistributionMode.STATEMENT]: "STATEMENT ROUTING",
  [common.ClientDistributionMode.CONNECTION]: "CONNECTION DISTRIBUTION",
  [common.ClientDistributionMode.STATEMENT_CONNECTION]: "ALL",
};

const SQL_OWN_DIST_MODE = "SELECT CLIENT_DISTRIBUTION_MODE FROM M_CONNECTIONS WHERE OWN = 'TRUE'";

function setServerDistMode(client, mode, cb) {
  const sql =
    mode === null
      ? "ALTER SYSTEM ALTER CONFIGURATION ('indexserver.ini', 'SYSTEM') " +
        "UNSET ('distribution', 'client_distribution_mode') WITH RECONFIGURE"
      : "ALTER SYSTEM ALTER CONFIGURATION ('indexserver.ini', 'SYSTEM') SET " +
        "('distribution', 'client_distribution_mode') = '" +
        mode +
        "' WITH RECONFIGURE";
  client.exec(sql, cb);
}

describe("db", function () {
  before(db.init.bind(db));
  after(db.end.bind(db));

  describeRemoteDB("#StatementDistribution", function () {
    it("client _distributionMode matches M_CONNECTIONS after connect", function (done) {
      const client = hdb.createClient(getOptions());
      client.connect(function (err) {
        if (err) {
          return done(err);
        }
        const clientMode = client._connection._distributionMode;
        client.exec(SQL_OWN_DIST_MODE, function (err, rows) {
          client.disconnect(function () {
            if (err) {
              return done(err);
            }
            const expected = DIST_MODE_STRING[clientMode];
            assert.ok(expected !== undefined, "unexpected _distributionMode: " + clientMode);
            assert.strictEqual(rows[0].CLIENT_DISTRIBUTION_MODE, expected);
            done();
          });
        });
      });
    });

    it("_distributionMode is OFF when distribution='off' is requested", function (done) {
      const client = hdb.createClient(getOptions({distribution: "off"}));
      client.connect(function (err) {
        if (err) {
          return done(err);
        }
        assert.strictEqual(client._connection._distributionMode, common.ClientDistributionMode.OFF);
        client.exec(SQL_OWN_DIST_MODE, function (err, rows) {
          client.disconnect(function () {
            if (err) {
              return done(err);
            }
            assert.strictEqual(rows[0].CLIENT_DISTRIBUTION_MODE, "OFF");
            done();
          });
        });
      });
    });

    describe("distributed negotiation matrix", function () {
      let adminClient;

      before(function (done) {
        adminClient = hdb.createClient(getOptions());
        adminClient.connect(function (err) {
          if (err) {
            return done(err);
          }
          done();
        });
      });

      beforeEach(function (done) {
        // Reset server config to default
        setServerDistMode(adminClient, null, done);
      });

      afterEach(function (done) {
        // Restore server config to default
        setServerDistMode(adminClient, null, done);
      });

      after(function (done) {
        adminClient.disconnect(done);
      });

      // serverMode: value to set via ALTER SYSTEM (null = clear/default)
      // clientMode: distribution connect option (undefined = not set)
      // expectedEnum: expected ClientDistributionMode enum value after connect
      function checkMode(serverMode, clientMode, expectedEnum) {
        const label =
          "server=" +
          (serverMode || "<default>") +
          " client=" +
          (clientMode || "<default>") +
          " → " +
          DIST_MODE_STRING[expectedEnum];

        it(label, function (done) {
          setServerDistMode(adminClient, serverMode, function (err) {
            if (err) {
              return done(err);
            }
            const client = hdb.createClient(getOptions({distribution: clientMode}));
            client.connect(function (err) {
              if (err) {
                return done(err);
              }
              const actual = client._connection._distributionMode;
              client.exec(SQL_OWN_DIST_MODE, function (err, rows) {
                client.disconnect(function () {
                  if (err) {
                    return done(err);
                  }
                  assert.strictEqual(
                    actual,
                    expectedEnum,
                    "expected " + DIST_MODE_STRING[expectedEnum] + " but got " + actual,
                  );
                  assert.strictEqual(
                    rows[0].CLIENT_DISTRIBUTION_MODE,
                    DIST_MODE_STRING[expectedEnum],
                    "M_CONNECTIONS disagrees: got '" + rows[0].CLIENT_DISTRIBUTION_MODE + "'",
                  );
                  done();
                });
              });
            });
          });
        });
      }

      const OFF = common.ClientDistributionMode.OFF;
      const STMT = common.ClientDistributionMode.STATEMENT;

      // server=off: always forces OFF regardless of client request
      checkMode("off", "off", OFF);
      checkMode("off", "statement", OFF);

      // server=statement: supports statement routing
      checkMode("statement", "off", OFF);
      checkMode("statement", "statement", STMT);

      // server=connection: client only supports statement, so sends OFF
      checkMode("connection", "off", OFF);
      checkMode("connection", "statement", OFF);

      // server=all: supports both, but client only requests up to STATEMENT
      checkMode("all", "off", OFF);
      checkMode("all", "statement", STMT);

      // server=default (unset): server decides
      checkMode(null, "off", OFF);
      checkMode(null, "statement", STMT);

      // default client mode (no distribution option set) must stay OFF even when
      // the server supports distribution
      checkMode(null, undefined, OFF);
    });
  });
});
