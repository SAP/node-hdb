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
const Connection = require("../lib/protocol/Connection");
const common = require("../lib/protocol/common");
const mock = require("./mock");
const {PhysicalConnection} = require("../lib/protocol/PhysicalConnection");
const {Location, IgnoreTopologyEnum} = require("../lib/protocol/ConnectionTopology");
const {TopologyTestUtils} = require("./TestUtil");

function registerMockPconn(connection) {
  const pconn = new PhysicalConnection(1, undefined);
  pconn.authenticate = function mockAuthenticate(conn, manager, authOptions, cb) {
    const authReply = {authentication: manager.initialData()};
    if (authReply.authentication instanceof Error) {
      return cb(authReply.authentication);
    }
    manager.initialize(authReply.authentication, function (err) {
      if (err) {
        return cb(err);
      }
      const connectReply = {
        authentication: manager.finalData(),
        connectOptions: conn.connectOptions.getOptions().filter(co => {
          return co.name === common.ConnectOption.CLIENT_DISTRIBUTION_MODE;
        }),
      };
      if (connectReply.authentication instanceof Error) {
        return cb(connectReply.authentication);
      }
      conn.connectOptions.setOptions(connectReply.connectOptions);
      manager.finalize(connectReply.authentication);
      conn._settings.user = manager.userFromServer;
      cb(null, connectReply);
    });
  };
  connection._physicalConnections.addAnchorConnection(pconn);
}

describe("Lib", function () {
  describe("#StatementDistribution", function () {
    describe("negotiation", function () {
      it("defaults _distributionMode to OFF when no option is set", function () {
        const conn = new Connection({host: "h", port: 30015});
        assert.strictEqual(conn._distributionMode, common.ClientDistributionMode.OFF);
      });

      function expectModeAfterConnect(value, expectedMode, done) {
        const conn = new Connection({host: "h", port: 30015});
        conn._createAuthenticationManager = mock.createManager;
        registerMockPconn(conn);
        const opts = value === undefined ? {} : {distribution: value};
        conn.connect(opts, function (err) {
          assert.ifError(err);
          assert.strictEqual(conn._distributionMode, expectedMode);
          done();
        });
      }

      it("parses distribution='off' to OFF", function (done) {
        expectModeAfterConnect("off", common.ClientDistributionMode.OFF, done);
      });

      it("parses distribution='statement' to STATEMENT", function (done) {
        expectModeAfterConnect("statement", common.ClientDistributionMode.STATEMENT, done);
      });

      it("parses distribution='STATEMENT' (uppercase) to STATEMENT", function (done) {
        expectModeAfterConnect("STATEMENT", common.ClientDistributionMode.STATEMENT, done);
      });

      it("treats distribution='connection' as unsupported (OFF)", function (done) {
        expectModeAfterConnect("connection", common.ClientDistributionMode.OFF, done);
      });

      it("treats distribution='all' as unsupported (OFF)", function (done) {
        expectModeAfterConnect("all", common.ClientDistributionMode.OFF, done);
      });

      it("treats unknown distribution value as OFF", function (done) {
        expectModeAfterConnect("bogus", common.ClientDistributionMode.OFF, done);
      });

      it("treats distribution='statement_connection' as unsupported (OFF)", function (done) {
        expectModeAfterConnect("statement_connection", common.ClientDistributionMode.OFF, done);
      });

      it("parses distribution='statement_only' to STATEMENT", function (done) {
        expectModeAfterConnect("statement_only", common.ClientDistributionMode.STATEMENT, done);
      });

      it("sends clientDistributionMode = DEFAULT_DISTRIBUTION_MODE by default", function (done) {
        const conn = new Connection({host: "h", port: 30015});
        conn._createAuthenticationManager = mock.createManager;
        registerMockPconn(conn);
        conn.connect({}, function (err) {
          assert.ifError(err);
          assert.strictEqual(
            conn.connectOptions.clientDistributionMode,
            common.DEFAULT_DISTRIBUTION_MODE,
          );
          done();
        });
      });

      it("sends clientDistributionMode = STATEMENT when distribution='statement'", function (done) {
        const conn = new Connection({host: "h", port: 30015});
        conn._createAuthenticationManager = mock.createManager;
        registerMockPconn(conn);
        conn.connect({distribution: "statement"}, function (err) {
          assert.ifError(err);
          assert.strictEqual(
            conn.connectOptions.clientDistributionMode,
            common.ClientDistributionMode.STATEMENT,
          );
          done();
        });
      });

      it("connect()-time distribution option overrides constructor value", function (done) {
        const conn = new Connection({host: "h", port: 30015});
        assert.strictEqual(conn._distributionMode, common.ClientDistributionMode.OFF);
        conn._createAuthenticationManager = mock.createManager;
        registerMockPconn(conn);
        conn.connect({distribution: "statement"}, function (err) {
          assert.ifError(err);
          assert.strictEqual(conn._distributionMode, common.ClientDistributionMode.STATEMENT);
          done();
        });
      });

      it("adopts server returned mode after CONNECT reply", function () {
        const conn = new Connection({host: "h", port: 30015});
        conn._distributionMode = common.ClientDistributionMode.STATEMENT;
        const replyOptions = [{
          name: common.ConnectOption.CLIENT_DISTRIBUTION_MODE,
          value: common.ClientDistributionMode.OFF,
        }];
        conn._updateDistributionMode(replyOptions);
        assert.strictEqual(conn._distributionMode, common.ClientDistributionMode.OFF);
      });

      it("forces OFF when server returns a mode this client doesn't support", function () {
        [
          common.ClientDistributionMode.CONNECTION,
          common.ClientDistributionMode.STATEMENT_CONNECTION,
        ].forEach(function (unsupportedMode) {
          const conn = new Connection({host: "h", port: 30015});
          conn._distributionMode = common.ClientDistributionMode.STATEMENT;
          conn._updateDistributionMode([
            {
              name: common.ConnectOption.CLIENT_DISTRIBUTION_MODE,
              value: unsupportedMode,
            },
          ]);
          assert.strictEqual(conn._distributionMode, common.ClientDistributionMode.OFF);
        });
      });

      it("forces OFF when server reply omits clientDistributionMode (old server)", function () {
        const conn = new Connection({host: "h", port: 30015});
        conn._distributionMode = common.ClientDistributionMode.STATEMENT;
        conn._updateDistributionMode([]);
        assert.strictEqual(conn._distributionMode, common.ClientDistributionMode.OFF);
      });

      it("forces _distributionMode to OFF when _setIgnoreTopology fires", function () {
        const conn = new Connection({host: "h", port: 30015});
        conn._distributionMode = common.ClientDistributionMode.STATEMENT;
        const {IgnoreTopologyEnum} = require("../lib/protocol/ConnectionTopology");
        conn._setIgnoreTopology(IgnoreTopologyEnum.IgnoreTopology_InvalidTopology);
        assert.strictEqual(conn._distributionMode, common.ClientDistributionMode.OFF);
      });

      it("_setIgnoreTopology also resets connectOptions.clientDistributionMode to OFF", function () {
        const conn = new Connection({host: "h", port: 30015});
        const {IgnoreTopologyEnum} = require("../lib/protocol/ConnectionTopology");
        // Simulate post-connect() state: STATEMENT was pushed to the wire bag.
        conn._distributionMode = common.ClientDistributionMode.STATEMENT;
        conn.connectOptions.setOptions([
          {
            name: common.ConnectOption.CLIENT_DISTRIBUTION_MODE,
            value: common.ClientDistributionMode.STATEMENT,
          },
        ]);
        assert.strictEqual(
          conn.connectOptions.clientDistributionMode,
          common.ClientDistributionMode.STATEMENT,
        );
        conn._setIgnoreTopology(IgnoreTopologyEnum.IgnoreTopology_InvalidTopology);
        assert.strictEqual(
          conn.connectOptions.clientDistributionMode,
          common.ClientDistributionMode.OFF,
        );
      });
    });

    describe("pconn location", function () {
      it("anchor pconn gets a Location populated with connect host and port after open()", function (done) {
        const conn = new Connection({});
        conn._connectFn = function (options, connectListener) {
          const socket = mock.createSocket({});
          process.nextTick(() => connectListener(null, socket));
          return socket;
        };
        conn.open({host: "myhost.example", port: 30015}, function (err) {
          assert.ifError(err);
          const pconn = conn._physicalConnections.getAnchorConnection();
          assert.ok(pconn, "anchor pconn should be registered");
          const loc = pconn._location;
          assert.ok(loc, "anchor pconn _location should be defined after open");
          assert.strictEqual(loc._host, "myhost.example");
          assert.strictEqual(loc._port, 30015);
          done();
        });
      });

      it("_updateTopology uses the delivering pconn's port for port-forwarding detection", function () {
        const ownRecord = TopologyTestUtils.createDummyTopologyUpdateRecord();
        ownRecord.host = "db.example";
        ownRecord.port = 30015;
        ownRecord.volumeId = 3;
        ownRecord.isOwn = true;

        const pconnA = new PhysicalConnection(1, undefined);
        pconnA._location = new Location({host: "db.example", port: 30015});

        const connA = new Connection({host: "db.example", port: 30015});
        connA._updateTopology([ownRecord], pconnA);
        assert.strictEqual(
          connA._ignoreTopology,
          IgnoreTopologyEnum.IgnoreTopology_NotIgnoring,
          "topology should be accepted when pconn port matches",
        );

        // pconnB connected on port 34567 — different from the topology record's 30015,
        // simulating a port-forwarded connection where the client port doesn't match.
        const pconnB = new PhysicalConnection(2, undefined);
        pconnB._location = new Location({host: "db.example", port: 34567});

        const connB = new Connection({host: "db.example", port: 34567});
        connB._updateTopology([ownRecord], pconnB);
        assert.strictEqual(
          connB._ignoreTopology,
          IgnoreTopologyEnum.IgnoreTopology_PortForwarding,
          "port-forwarding should be detected when pconn port does not match topology record",
        );
      });
    });
  });
});
