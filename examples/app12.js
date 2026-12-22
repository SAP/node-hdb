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

// One way to configure the OpenTelemetry SDK in your application is to
// follow the https://opentelemetry.io/docs/zero-code/js/ example.
// Then run the following command:
// OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=<your-endpoint> OTEL_SERVICE_NAME=example-service-name node --require @opentelemetry/auto-instrumentations-node/register examples/app12.js

const client = require('./client');

// The hdb.isOpenTelemetrySupported boolean value can be used to determine
// if the hdb driver supports OpenTelemetry.
// Note other conditions need to be met to be able to trace to OpenTelemetry

function cleanup(client, stmt, callback) {
    if(stmt) {
        stmt.drop(function(err) {
            cleanup(client, undefined, callback);
        });
    } else {
        // This rollback is unnecessary.
        // It is here only to demonstrate that rollbacks are traced to OpenTelemetry.
        client.rollback(function(err) {
            client.end();
            callback();
        });
    }
}

function gotError(err, client, stmt, callback) {
    console.log(err);
    cleanup(client, stmt, callback);
}

function doExecute(callback) {
    client.connect(function(err) {
        if(err) {
            return gotError(err, client, null, callback);
        }
        client.prepare("SELECT 'myValue' FROM DUMMY", function(err, stmt) {
            if(err) {
                return gotError(err, client, null, callback);
            }
            stmt.exec({rowsAsArray: true}, function(err, rows) {
                if(err) {
                    return gotError(err, client, stmt, callback);
                }
                console.log(rows);
                cleanup(client, stmt, callback);
            });
        });
    });
}

// Do an HTTP get so that the node-hdb spans traced
// will have a parent span.
const http = require("http");
const server = http.createServer(function onRequest(req, res) {
  function onExecuteDone(err, result) {
    // end http request
    res.end();
    // stop process in 10 seconds so any cached tracing is sent
    setTimeout(() => process.exit(0), 10000);
  }
  // do the Database Execute
  doExecute(onExecuteDone);
}).listen(8001).on("listening", () => http.get("http://localhost:" + server.address().port));

