// Copyright 2026 node-hdb contributors.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND,
// either express or implied. See the License for the specific
// language governing permissions and limitations under the License.
'use strict';

require('should');
var assert = require('assert');
var Writer = require('../lib/protocol/Writer');
var TypeCode = require('../lib/protocol/common').TypeCode;

function parameterBytes(type, value) {
  return new Promise(function (resolve, reject) {
    var writer = Writer.create({ types: [TypeCode[type]], fractions: [2], values: [value] });
    writer.getParameters(1024, function (err, buffer) {
      if (err) {
        return reject(err);
      }
      resolve(buffer);
    });
  });
}

describe('Lib', function () {
  describe('#Writer decimal string validation', function () {
    ['DECIMAL', 'FIXED8', 'FIXED12', 'FIXED16'].forEach(function (type) {
      it('should reject sign-only values for ' + type, function () {
        ['+', '-', '+.', '-.'].forEach(function (value) {
          assert.throws(function () {
            Writer.create({ types: [TypeCode[type]], fractions: [2], values: [value] });
          }, { message: 'Wrong input for ' + type + ' type' });
        });
      });

      it('should reject exponent-only values for ' + type, function () {
        ['e2', '.e-2', '+e+2', '-.e2'].forEach(function (value) {
          assert.throws(function () {
            Writer.create({ types: [TypeCode[type]], fractions: [2], values: [value] });
          }, { message: 'Wrong input for ' + type + ' type' });
        });
      });

      it('should preserve valid numeric spellings and invalid-input baselines for ' + type, async function () {
        var equivalent = [
          ['.8', '0.8'], ['+.8e1', '8'], ['-.8e-1', '-0.08'],
          ['8.', '8'], ['+.0', '0'], ['0.e-2', '0e-2']
        ];
        // FIXED8/12 already reject negative zero; this change only validates missing digits.
        if (type === 'DECIMAL' || type === 'FIXED16') {
          equivalent.push(['-.0', '-0']);
        }
        for (var pair of equivalent) {
          var actual = await parameterBytes(type, pair[0]);
          var expected = await parameterBytes(type, pair[1]);
          assert(Buffer.isBuffer(actual));
          assert.deepStrictEqual(actual, expected, pair[0] + ' must encode like ' + pair[1]);
        }
        ['', '.', '1^6', false].forEach(function (value) {
          assert.throws(function () {
            Writer.create({ types: [TypeCode[type]], fractions: [2], values: [value] });
          }, { message: 'Wrong input for ' + type + ' type' });
        });
      });
    });
  });
});
