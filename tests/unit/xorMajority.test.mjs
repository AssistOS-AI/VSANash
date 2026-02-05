import test from "node:test";
import assert from "node:assert/strict";

import { BipolarSpace } from "../../src/hdc/BipolarSpace.mjs";
import { XorMajorityShardedKB } from "../../src/hdc/XorMajorityShardedKB.mjs";

test("XOR-majority: a single stored triple is retrieved exactly (top-1)", () => {
  const D = 256;
  const entities = ["e0", "e1", "e2"];
  const relations = ["r0"];
  const entitySpace = new BipolarSpace({ seed: "seed", D, ids: entities });
  const relationSpace = new BipolarSpace({ seed: "seed", D, ids: relations });

  const kb = new XorMajorityShardedKB({ D, shardCount: 1, entitySpace, relationSpace });
  kb.addFactToShard({ fact_id: "f0", s: "e0", r: "r0", o: "e1", weight: 1 }, 0);
  kb.finalize();

  const ranking = kb.answerSingleHop({ sId: "e0", rId: "r0", topM: 1, topK: 3 });
  assert.equal(ranking[0].id, "e1");
});

test("XOR-majority: router selects the subject-hash shard for a single fact", () => {
  const D = 256;
  const K = 8;
  const entities = ["e0", "e1"];
  const relations = ["r0"];
  const entitySpace = new BipolarSpace({ seed: "seed", D, ids: entities });
  const relationSpace = new BipolarSpace({ seed: "seed", D, ids: relations });

  const kb = new XorMajorityShardedKB({ D, shardCount: K, entitySpace, relationSpace });
  const shardId = XorMajorityShardedKB.subjectHashShardId("e0", K);
  kb.addFactToShard({ fact_id: "f0", s: "e0", r: "r0", o: "e1", weight: 1 }, shardId);
  kb.finalize();

  const routed = kb.routeShards("e0", "r0", 1);
  assert.equal(routed[0], shardId);
});

