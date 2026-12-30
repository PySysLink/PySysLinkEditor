# PySysLink VS Code Extension

A Visual Studio Code extension for **PySysLink**, a block‑diagram simulation environment similar to Simulink.  
This extension provides:

- **Block Editor**: Draw, arrange and connect high‑level blocks in a graphical canvas.  
- **Property Inspector**: Edit block parameters, including expressions and initialization scripts.  
- **Live Simulation**: Launch a Python‑based simulation server (using your selected Python interpreter) and receive progress, display, and plot events in the editor.  
- **Block Palette**: Browse installed block libraries and drag‑and‑drop blocks into your diagram.

---

## 🔧 Prerequisites

1. **Python 3.10+** installed on your system.  
2. **PySysLink Toolkit** installed in your Python environment:  
   ```bash
   pip install pysyslink-toolkit
   ```

3. **VS Code Python Extension** by Microsoft (automatically prompted on first run).

---

## 🚀 Features & Quick Start

1. **Open or Create** a `.pslk` model file (JSON).
2. **Launch the Block Editor**:

   * Right‑click your file in Explorer ▶ **Open With** ▶ **PySysLink Block Editor**.
3. **Draw your Diagram**:

   * Drag blocks from the **Block Palette** sidebar onto the canvas.
   * Or double‑click on an empty place of the canvas, write part of the name of a block, and press Enter to insert the best match, that is highlighted, or click on another one.
   * Right‑click on the elements, or on the canvas, to cut, copy, paste, rotate and more.
   * Move the selection with the arrow keys, one step of the grid each time, or one pixel if the grid is not active.
   * Drag with Ctrl pressed to move a copy, and double‑click on a link with Shift pressed to select all of it.
   * Connect ports by clicking and dragging between blocks.
   * Double‑click on a link to give a name to its signal, that the scopes show in their legend. Drag the name to move it to other places next to the link.
   * To tidy a large diagram, select some blocks and press Ctrl+G to move them to a new subsystem. The links that cross its border get their ports.
   * Add a *note* to write a text on the diagram, that does not change the simulation. Double‑click on it to edit the text, where `$\dot{x} = -k x$` is a LaTeX equation (`$$` for a bigger one, in its own line). Escape cancels the edition, and Ctrl+Enter or a click outside saves it.
4. **Edit Parameters**:

   * Select a block ▶ edit its properties (literals or expressions) in the sidebar form.
   * (Optional) Create an `init_script.py` next to the model, whose variables can be used in the expressions.
5. **Run Simulation**:

   * Click the ▶ “Play” button in the editor toolbar. The model is saved, and simulated in a terminal. No other file is needed.
   * Double‑click on a scope to see its plot. If its window stays open, the plot is drawn again after each simulation.

---

## Configuration Files

A new model works without any other file. These ones are optional:

| File | Name | Content |
|---|---|---|
| **Simulation Options** | `simulation_options.yaml` | Only the options to change. For example, `StopTime: 20` simulates 20 seconds instead of 10 |
| **Initialization Script** | `init_script.py` | Python code, whose variables can be used in the properties of the blocks |
| **Toolkit Config** | `toolkit_config.yaml` | Folders with more plugins (`plugin_paths`), and another organization of the block palette (`block_palette_path`) |

The files with these names in the folder of the model are used automatically, by all the models of the folder. To use a file with another name or folder, select it in the toolbar: it has priority. The ✕ button stops using the selected file.

All the options and their default values are in the [documentation of the toolkit](https://github.com/PySysLink/PySysLinkToolkit#configuration-files-of-a-model).

---

## 🧩 Submodels

A submodel is a system in its own `.spslk` file, that is used as a block in any number of models. It can not be simulated by itself: the simulation options, the toolkit configuration and the initialization script are the ones of the model that uses it.

1. **Add** the block *submodel* of the palette, and double‑click on it to choose its file. To create a new one, write its name (for example `pid.spslk`) and click on **Open submodel**. The parameters of the submodel appear after **Apply**.
2. **Draw** its content in the same editor. The blocks *input_port* and *output_port* are the ports of the submodel.
3. **Edit mask** defines the parameters of the block, with the same YAML as the blocks of the plugins, and a Python script that can calculate more variables from them:

   ```yaml
   blockText: PI
   configurationValues:
     - {name: Kp, type: double, defaultValue: 1.0}
     - {name: Ti, type: double, defaultValue: 0.5, unit: s}
   ```

   ```python
   Ki = Kp / Ti
   ```

   The window shows the errors and the resulting variables while they are edited.
4. **Save** it, and the blocks that use it get its ports and parameters. The parameters that they already had keep their values.

The blocks of a submodel can use its parameters, the variables of its script, and the variables of the model. If they have the same name, the ones of the submodel are used.

The **Context** of the toolbar is the block whose variables, toolkit configuration and scope results are used while the submodel is edited. It is the one that it was opened from, and it can be changed. It is not saved in the file. The diagram is always drawn with the default values of the parameters. **← Back** returns to the system where that block is.

---

## 📄 Model JSON Format

Your `.pslk` file is plain JSON:

```jsonc
{
  "version": 1,
  "simulation_configuration": "options.yaml",
  "initialization_python_script_path": "",
  "toolkit_configuration_path": "",
  "blocks": [
    {
      "id": "block1",
      "label": "Gain",
      "x": 200,
      "y": 150,
      "properties": {
        "Gain": { "type": "double", "value": "2 * k" }
      }
    }
  ],
  "links": [
    /* … */
  ]
}
```

* **`simulation_configuration`**, **`initialization_python_script_path`** and **`toolkit_configuration_path`** (optional): the selected [configuration files](#configuration-files), relative to the folder of the model.
* **`properties`**: the numeric ones can be expressions with the variables of the initialization script.

---

## 📝 Log Messages

The messages of the editor are in the output channel **PySysLink** (**View** ▶ **Output**), together with the ones of the toolkit when the editor uses it. The messages of a simulation are in its terminal. All of them have the time, the level and their origin:

```
19:45:07.792 WARN  [engine/parsing] ...
```

Two settings choose which ones are shown, in the editor and in the simulations:

* **`pysyslink.log.level`**:
  * `silent`: none.
  * `error`: only the errors.
  * `warning` (default): errors and warnings.
  * `verbose`: also the debug messages of the topics in `pysyslink.log.topics`.
  * `extra-verbose`: all of them.
* **`pysyslink.log.topics`**: for example `["editor/links", "engine/solver", "toolkit"]`. The topics of the editor are `document`, `links`, `selection`, `rendering` and `server`, and `pysyslink --list-log-topics` shows the other ones.

Changes apply immediately to the editor, and to the simulations that are started after them.

---

## ⚙️ Configuration

* **Python Interpreter**: The extension uses the active interpreter from the VS Code Python extension, for the palette and to run the simulations.
* **Toolkit Location**: Make sure `pysyslink-toolkit` is installed in that environment.
* **Block Palette**: Blocks are organized in the categories of the default palette file of the toolkit. To use your own, set `block_palette_path` in the toolkit configuration file, and refresh the palette. The format is described in the toolkit documentation.

---

## 📦 Release a New Version

For the developers of the extension. If it needs changes of the toolkit or of the simulation engine, release them first: with a new version number and a tag like `v0.4.0`, GitHub publishes them.

1. **Prepare the version**: write its number in `package.json` and `package-lock.json` with `npm version 0.4.0 --no-git-tag-version`, and its changes in `CHANGELOG.md`. The Marketplace shows that file and this one.
2. **Install the tools**, only the first time:

   ```bash
   npm ci
   npm install -g @vscode/vsce
   npx playwright install chromium   # The browser of the tests
   ```

3. **Run the tests**:

   ```bash
   npm run lint
   npm run test:unit
   npm run test:browser
   ```

4. **Create the package**, `pysyslink-editor-0.4.0.vsix`. It also compiles the extension:

   ```bash
   vsce package
   ```

5. **Try the package** in a normal window of VS Code, as it does not have all the files of the project. Check at least the icons, the equations of the blocks, and a simulation with a scope:

   ```bash
   code --install-extension pysyslink-editor-0.4.0.vsix --force
   ```

6. **Commit and tag** the version:

   ```bash
   git commit -am "Version 0.4.0"
   git tag v0.4.0
   git push origin main v0.4.0
   ```

7. **Publish** the package that was tried. A published version can not be replaced, only followed by another one:

   ```bash
   vsce login PySysLink   # Only if there is not a valid token in this computer
   vsce publish --packagePath pysyslink-editor-0.4.0.vsix
   ```

   It takes some minutes to be available. `vsce show PySysLink.pysyslink-editor` shows the published versions.

The token of `vsce login` is created in [Azure DevOps](https://dev.azure.com), in **Personal access tokens**, for **All accessible organizations** and with the scope **Marketplace ▶ Manage**. These tokens stop working on January 27, 2027. After that, the extension has to be published from GitHub Actions with [Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension). Without a token, the package can also be uploaded in the [page of the publisher](https://marketplace.visualstudio.com/manage/publishers/PySysLink).

---

## 📝 License

[GNU General Public License, version 3](LICENSE) © Pello Usabiaga

---

