/** The one Explain diagram of the production course: a map, a timeline, a graph or bars, whichever the step asks for. */
import type { Engine, EngineOptions, Theme } from "../types.ts";
import { ProdBarsScene, type BarsId } from "./bars-scene.ts";
import { ProdCardsScene, type DiagramId } from "./cards-scene.ts";
import { ProdGraphScene, type GraphId } from "./graph-scene.ts";
import { ProdStoryScene, type StoryId } from "./story-scene.ts";

/** Exactly one of them is set. */
export interface ProdState {
  diagram: DiagramId;
  story: StoryId;
  graph: GraphId;
  bars: BarsId;
}

export class ProdScene implements Engine<ProdState> {
  readonly viewBox = "0 0 720 420";
  private readonly cards: ProdCardsScene;
  private readonly stories: ProdStoryScene;
  private readonly graphs: ProdGraphScene;
  private readonly times: ProdBarsScene;
  private on: ProdCardsScene | ProdStoryScene | ProdGraphScene | ProdBarsScene;

  constructor(options?: EngineOptions) {
    this.cards = new ProdCardsScene(options);
    this.stories = new ProdStoryScene(options);
    this.graphs = new ProdGraphScene(options);
    this.times = new ProdBarsScene(options);
    this.on = this.cards;
  }
  setState(st: Partial<ProdState>): void {
    this.on = st.story ? this.stories : st.graph ? this.graphs : st.bars ? this.times : this.cards;
    this.on.setState(st);
  }
  update(dt: number): void {
    this.on.update(dt);
  }
  render(theme: Theme): string {
    return this.on.render(theme);
  }
  describe(): string {
    return this.on.describe();
  }
  /** Only a timeline has steps and a result. */
  story(): ReturnType<ProdStoryScene["metrics"]> | null {
    return this.on === this.stories ? this.stories.metrics() : null;
  }
}
