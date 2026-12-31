# Problems to fix

Problems found while the documentation of version 0.4.0 was written and its examples were checked. The most important ones are at the
beginning of each section. This file is in the editor for now, but it has the problems of all the repositories.

Ideas for new features are not here, but in the roadmap of the documentation.

## Before the next release

- [ ] **Wrong results without any message, with several solvers** (engine). Two connected continuous blocks with a different
  `ContinuousSampleTimeGroup` are simulated as if they were not synchronized: a double integrator of a constant gives 0.1985 at 1 second
  instead of 0.5. A block with inherited sample time that is connected to both groups does give an error, "Continuous sample times are
  incompatible" (`SimulationModel.cpp:349`), but without the names of the blocks. `FindConnectedDiscreteSampleTimes`, in `PySysLinkBase/src/SimulationManager.cpp`, only looks for the links between a continuous
  and a discrete block. The simplest solution is an error for the links between two groups. The documentation tells the users to give the same group to
  all the connected blocks (*Blocks and time*).

## Simulation engine and its plugins

- [ ] When an input is not connected, the simulation can fail with "Sample time propagation failed: unresolved sample times remain and no
  progress can be made". This error does not name any block, only the previous warning does (`SimulationModel.cpp:582`).
- [ ] The plugins of other people can not be built with the packages of the releases, unless they use the same version of fmt, 9.1.0.
  `libPySysLinkBase.a` needs its symbols and does not have them, so the plugin gives an `undefined symbol: fmt::v9::vformat` when it is loaded. The
  engine could include fmt, or not use it in its interface. The libraries of C++ blocks do not have this problem.
- [ ] The plugins are loaded with `RTLD_GLOBAL` (`BlockTypeSupportPluginLoader.cpp:15`). If two of them have a class with the same name, the
  simulation ends with `free(): invalid pointer`. The documentation says to use a namespace for each library (*Creating blocks*).
- [ ] `BasicCppSupport/libraryPluginPath` only accepts one folder, so the own C++ libraries have to be installed with the engine, with `sudo`.
- [ ] `PySysLinkBase --version` shows `1.0`, instead of the version of the engine.
- [ ] `StopSimulation` with a constant input never stops the simulation. The constant blocks only compute their outputs, once at the start
  (`SimulationManager.cpp:551`), and this block acts in `UpdateStates`.
- [ ] Ngspice: the warnings "pause requested" and "run simulation interrupted" are shown at the end of simulations that are correct.
- [ ] Ngspice and GHDL blocks do not work with the packages of Ubuntu. The documentation says it (*External code*).
- [ ] The lists of `DataType` have types that some blocks do not support. The error appears when the model is simulated.
- [ ] The server of the OPC UA block has no security: anyone who can reach the port can read and write the values. The page of the block has a
  warning.
- [x] The rpm of the bundle says that its license is `Apache-2.0` (`CPACK_RPM_PACKAGE_LICENSE`, in `CMakeLists.txt`). Most of
  its components are GPL 3, and only `BlockLibrariesBasicBlocksBasicCpp` is Apache 2.0.

## Toolkit

- [ ] When a simulation fails, the file with the results of the previous one is kept, and the scopes show it as if it was the new one.
- [ ] If `PySysLinkBase` is not installed, `pysyslink run` only shows a `FileNotFoundError` (`simulate_system.py:34`). It should say what to install.
- [ ] Without the package `fmpy`, all the commands show a warning about the FMU plugin, also with models that do not have FMU files.
  `fmu_plugin.py` could import it only when it is used.
  In the server of the editor it is repeated in each call.
- [ ] `plugin_paths` replaces the default folder. A model with its own blocks has to write the path of the installation, so it can not be shared as it
  is with someone who has it in other place. An option to add folders to the default one would solve it.
- [ ] `ParseBlockLibraries.py:311` searches the plugins in `~/.local/...` without expanding the `~`, so they are never found.
- [ ] A new version is published in PyPI without running the tests (`.github/workflows/ci.yaml`).
- [ ] The initialization script runs many times when a model is opened, so what it prints is repeated, and a slow script makes the editor slow.

## Scopes

- [ ] The signal of a constant block only has one sample, so nothing is drawn.
- [ ] The discrete signals are joined with lines, instead of being constant between their samples.
- [ ] The names with LaTeX are shown as they are written in the interactive plots.
- [ ] A matrix signal needs a custom plot.

## Editor

- [ ] The code editor of the properties window is always dark (`theme: 'vs-dark'`, in `blockPropertiesEditor/PropertyEditor.ts:513`). After
  fixing it, take again the images of the documentation that have code.
- [ ] `F5` needs a global installation of TypeScript, as the task `compile-server` runs `tsc` and not `npx tsc` (`.vscode/tasks.json`).
- [ ] "Reset zoom" fits the blocks in the window, but not the links that go around them (`EditorRenderer.getContentBounds`).
- [ ] A link that is dragged from a free input to another link crosses the blocks.
- [ ] Some texts do not fit in their blocks: long decimals in the triangle of `Gain`, and the name of `PythonBlockEmbedded`. In the blocks with
  many ports, like `PackMatrix` and `UnpackMatrix`, the names of the ports are over their circles.

## Documentation

- [ ] The images of VS Code itself, in the pages *Installation* and *Getting started*, have the dark theme.
- [ ] `.vscode/settings.json` has a path that only exists in one computer.
- [ ] The code of the page *Creating blocks* is a copy of the folder `custom_blocks` of the examples. Copy it again after changing it.
- [ ] The PDF of Read the Docs has not been checked.

## Only in the computer of development

- [ ] There is an old FMU plugin in `/usr/local/lib/pysyslink_plugins/toolkit_block_libraries/toolkit_fmu_plugin`, so the FMU block appears
  twice.
- [ ] The installed OPC UA plugin needs `libopen62541.so.1.5`, which is not installed, so all the simulations show a warning. The one of the released
  package works. Installing the bundle again fixes it.
