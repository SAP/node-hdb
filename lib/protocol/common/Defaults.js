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
//
// Default values for user-configurable settings. The wire-level / protocol
// invariants live in Constants.js — this file holds only the fallbacks that
// apply when the user does not pass the corresponding setting.
"use strict";

const {IgnoreTopologyEnum} = require("../ConnectionTopology");
const ClientDistributionMode = require("./ClientDistributionMode");

module.exports = {
  DEFAULT_PACKET_SIZE: Math.pow(2, 17),
  DEFAULT_SPATIAL_TYPES: 0,
  DEFAULT_IGNORE_TOPOLOGY: IgnoreTopologyEnum.IgnoreTopology_NotIgnoring,
  // TODO: determine eventual default value once statement-distribution
  // implementation is complete
  DEFAULT_DISTRIBUTION_MODE: ClientDistributionMode.OFF,
};
