# Applications

Run a loose command from the repository root with `./dx run app/hello.dx "Hello!"`.
Build the [text extension](extension.dx) with `./dx build --module app/extension.dx`.

## Motion

The [motion module](motion/motion.dx) models a point bouncing between two walls.
Its [manifest](motion/dx.lib) declares the component target and WIT directory.
Follow the [component walkthrough](../wit/README.md#motion) to call it through a versioned WebAssembly interface.

## Outline

The [outline command](outline/main.dx) lists the line number and name of each public declaration in a dX source file.
It imports the [documentation package](../pkg/documentation) through its [manifest](outline/dx.lib).
With a self-hosted compiler, start at the repository root.

```sh
./dx deps --workspace . app/outline
cd app/outline
../../dx check --workspace ../.. --target outline
../../dx run --workspace ../.. --target outline < ../../std/comment.dx
```

The compiler needs the shared workspace to follow the package dependency.
The running command only reads standard input.

## Viewport

The [widget](viewport/widget.dx) centers a rectangle using a width supplied by its host.
Follow the [host walkthrough](../host/README.md#viewport) to try the same component with and without the grant.

## Label

The [label component](label/label.dx) counts Unicode scalars in a string supplied by a host.
The [walkthrough](../wit/README.md#label) shows how to pass UTF-8 through a fixed input page.
