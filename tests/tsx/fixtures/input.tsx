import { render } from "solid-js/web";
import type { Component, ComponentProps, JSX } from "solid-js";
import { ErrorBoundary, Index, Suspense, SuspenseList, mergeProps, onMount } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import h from "solid-js/h";
import html from "solid-js/html";
import { createRenderer } from "solid-js/universal";
import {
  Dialog,
  DialogContent,
} from "~/components/ui/dialog";

const oldExample = `import { ErrorBoundary, Suspense } from "solid-js";
<ErrorBoundary>
  <Suspense />
</ErrorBoundary>`;

const plain = unwrap(store);
const merged = mergeProps(defaults, props);

onMount(() => {
  measureLayout();
});

function App(props: ComponentProps<Component>) {
  return (
    <Theme.Provider value="dark">
      <SuspenseList revealOrder="together" tail="collapsed">
        <Suspense fallback={<Spinner />}>
          <ErrorBoundary fallback={err => <p>{err.message}</p>}>
            <Index each={items()}>
              {(item, i) => <Row item={item()} index={i} />}
            </Index>
          </ErrorBoundary>
        </Suspense>
      </SuspenseList>
      <button class="btn" classList={{ active: props.active }} use:tooltip={{ content: "Save" }} bool:disabled={props.disabled} />
    </Theme.Provider>
  );
}
