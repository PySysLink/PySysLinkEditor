# PySysLink VS Code Extension

A Visual Studio Code extension for **PySysLink**, a block‑diagram simulation environment similar to Simulink.  
This extension provides:

- **Block Editor**: Draw, arrange and connect high‑level blocks in a graphical canvas.  
- **Property Inspector**: Edit block parameters, including expressions and initialization scripts.  
- **Live Simulation**: Launch a Python‑based simulation server (using your selected Python interpreter) and receive progress, display, and plot events in the editor.  
- **Block Palette**: Browse installed block libraries and drag‑and‑drop blocks into your diagram.

---

## 🔧 Prerequisites

1. **Python 3.7+** installed on your system.  
2. **PySysLink Toolkit** installed in your Python environment:  
   ```bash
   pip install pysyslink-toolkit

3. **VS Code Python Extension** by Microsoft (automatically prompted on first run).

---

## 🚀 Features & Quick Start

1. **Open or Create** a `.pslk` model file (JSON).
2. **Launch the Block Editor**:

   * Right‑click your file in Explorer ▶ **Open With** ▶ **PySysLink Block Editor**.
3. **Draw your Diagram**:

   * Drag blocks from the **Block Palette** sidebar onto the canvas.
   * Or double‑click on an empty place of the canvas, write part of the name of a block, and click on it (or press Enter when it is the only one left).
   * Right‑click on the elements, or on the canvas, to cut, copy, paste, rotate and more.
   * Drag with Ctrl pressed to move a copy, and double‑click on a link to select all of it.
   * Connect ports by clicking and dragging between blocks.
4. **Edit Parameters**:

   * Select a block ▶ edit its properties (literals or expressions) in the sidebar form.
   * (Optional) Define a top‑level `initScript` in your JSON to run custom initialization code.
5. **Run Simulation**:

   * Click the ▶ “Play” button in the editor toolbar.
   * Watch progress notifications and view display/plot events inline.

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
  "initScript": "gain = np.sin(angle)",
  "blocks": [
    {
      "id": "block1",
      "label": "Gain",
      "x": 200,
      "y": 150,
      "properties": {
        "angle": "45",
        "gain": "np.sin(angle * pi/180)"
      }
    }
  ],
  "links": [
    /* … */
  ]
}
```

* **`initScript`** (optional): Python code run once before converting block parameters.
* **`properties`**: strings are evaluated as expressions (with `numpy` available as `np`).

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

* **Python Interpreter**: The extension uses the active interpreter from the VS Code Python extension.
* **Toolkit Location**: Make sure `pysyslink-toolkit` is installed in that environment.
* **Block Palette**: Blocks are organized in the categories of the default palette file of the toolkit. To use your own, set `block_palette_path` in the toolkit configuration file, and refresh the palette. The format is described in the toolkit documentation.

---

## 📝 License

Apache License Version 2.0 © Pello Usabiaga

---

