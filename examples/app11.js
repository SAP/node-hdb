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

const util = require('util');
const client = require('./client');
const DynatraceSDK = require('@dynatrace/oneagent-sdk');
const DynatraceAPI = DynatraceSDK.createInstance();

// The hdb.isDynatraceSupported boolean value can be used to determine
// if the hdb driver supports Dynatrace.
// Note other conditions need to be met to be able to trace to Dynatrace


function cleanup(client, stmt, callback) {
    if(stmt) {
        stmt.drop(function(err) {
            cleanup(client, undefined, callback);
        });
    } else {
        client.end();
        callback();
    }
}

function gotError(err, client, stmt, callback) {
    console.log(err);
    cleanup(client, stmt, callback);
}

function doExecute(callback) {
    client.connect(function(err) {
        if(err) {
            gotError(err, client, null, callback);
        } else {
            client.prepare("SELECT 'myValue' FROM DUMMY", function(err, stmt) {
                if(err) {
                    gotError(err, client, callback);
                } else {
                    // this execute is traced to Dynatrace if Dynatrace is enabled
                    stmt.exec({rowsAsArray: true}, function(err, rows) {
                        if(err) {
                            gotError(err, client, stmt, callback);
                        } else {
                            console.log(rows);
                            cleanup(client, stmt, callback);
                        }
                    });
                }
            });
        }
    });
}

// An HTTP request is used to create an inbound Dynatrace SDK trace
// From the @dynatrace/oneagent-sdk "Trace SQL database requests"
// description:
//     Please note that SQL database traces are only
//     created if they occur within some other SDK trace
//     (e.g. incoming remote call) or a OneAgent built-in trace
//     (e.g. incoming web request).
const http = require("http");
const server = http.createServer(function onRequest(req, res) {
  function onExecuteDone(err, result) {
    // end http request
    res.end();
    // stop process in 10 seconds
    setTimeout(() => process.exit(0), 10000);
  }
  // do the Database Execute
  doExecute(onExecuteDone);
}).listen(8001).on("listening", () => http.get("http://localhost:" + server.address().port));

