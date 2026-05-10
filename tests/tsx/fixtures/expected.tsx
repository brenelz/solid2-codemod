import { render } from "@solidjs/web";
import type { ComponentProps, JSX } from "@solidjs/web";
import type { Component } from "solid-js";
import { Errored, For, Loading, Reveal, merge, onSettled } from "solid-js";
import { createStore, snapshot } from "solid-js";
import h from "@solidjs/h";
import html from "@solidjs/html";
import { createRenderer } from "@solidjs/universal";
import {
  Dialog,
  DialogContent,
} from "~/components/ui/dialog";

const oldExample = `import { ErrorBoundary, Suspense } from "solid-js";
<ErrorBoundary>
  <Suspense />
</ErrorBoundary>`;

const plain = snapshot(store);
const merged = merge(defaults, props);

onSettled(() => {
  measureLayout();
});

function App(props: ComponentProps<Component>) {
  return (
    <Theme value="dark">
      <Reveal order="together" collapsed>
        <Loading fallback={<Spinner />}>
          <Errored fallback={err => <p>{err.message}</p>}>
            <For each={items()} keyed={false}>
              {(item, i) => <Row item={item()} index={i()} />}
            </For>
          </Errored>
        </Loading>
      </Reveal>
      <button disabled={props.disabled} class={["btn", { active: props.active }]} ref={tooltip({ content: "Save" })} />
    </Theme>
  );
}
