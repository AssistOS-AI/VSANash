import { HrrMemory } from "./HrrMemory.mjs";
import { RouterMemory } from "./RouterMemory.mjs";

export class Shard {
  constructor(D) {
    this.factMemory = new HrrMemory(D);
    this.routerMemory = new RouterMemory(D);
    this.factCount = 0;
  }
}
