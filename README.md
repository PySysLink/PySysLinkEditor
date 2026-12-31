# PySysLink Editor

Extension of Visual Studio Code to draw and simulate block diagrams. It is part of [PySysLink](https://github.com/PySysLink), an open source framework for the simulation of dynamic systems, inspired by tools like Simulink.

![Model of a DC motor with a PID controller](https://raw.githubusercontent.com/PySysLink/PySysLinkDocumentation/main/source/_static/media/dc_motor/diagram.png)

**[Documentation](https://pysyslink.readthedocs.io/en/latest/)** · [First model](https://pysyslink.readthedocs.io/en/latest/getting_started.html) · [Examples](https://github.com/PySysLink/PySysLinkExamples) · [Block library](https://pysyslink.readthedocs.io/en/latest/block_library_reference.html)

## Features

- **Block diagrams**: more than 60 blocks for continuous and discrete systems, with subsystems, matrix signals and notes with equations.
- **Python expressions**: the properties of the blocks can use the variables of a script, NumPy included.
- **Simulation in the editor**: the results are shown in the scopes of the model, that are updated after each simulation.
- **Reusable models**: a submodel is a block with its own parameters, saved in a file and used in any number of models.
- **External code**: Python and C++ code, FMU files, SPICE circuits and VHDL designs can be blocks of the same model.
- **Text files**: the models are JSON files, that can be saved in a version control system.

![Editor with a model and the palette of blocks](https://raw.githubusercontent.com/PySysLink/PySysLinkDocumentation/main/source/_static/media/pid_submodel/submodel.png)

## Installation

It works in Linux, and in Windows with [WSL](https://learn.microsoft.com/windows/wsl/install). Besides this extension, it needs:

1. The simulation engine: download the package for your distribution from the [releases of PySysLinkBaseBundle](https://github.com/PySysLink/PySysLinkBaseBundle/releases), and install it.
2. Python 3.10 or newer, with the toolkit:

   ```bash
   python -m pip install pysyslink-toolkit
   ```

3. This Python environment, selected in VS Code with the command **Python: Select Interpreter**.

All the steps are described in the [installation](https://pysyslink.readthedocs.io/en/latest/installation.html) page.

## First Simulation

1. Create an empty file with the extension `.pslk`, and open it.
2. Drag the blocks *Step*, *TransferFunction* and *scope* from the palette to the diagram.
3. Drag from the output of each block to the input of the next one to connect them.
4. Click on the run button, on the top right of the editor.
5. Double click on the scope to see the result.

Double click on any other block to change its properties. The tutorial [First model](https://pysyslink.readthedocs.io/en/latest/getting_started.html) continues with the variables and the simulation options, and [The editor](https://pysyslink.readthedocs.io/en/latest/editor.html) describes all the actions and keyboard shortcuts.

## Problems

The page [Problems and log messages](https://pysyslink.readthedocs.io/en/latest/troubleshooting.html) has the most common ones. If yours is not there, write an [issue](https://github.com/PySysLink/PySysLinkEditor/issues).

## Development

To run the extension from its sources, see [Building and contributing](https://pysyslink.readthedocs.io/en/latest/contributing.html#editor).

## Release a New Version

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

## License

[GNU General Public License, version 3](LICENSE) © Pello Usabiaga

The extension includes other libraries, with their licenses in the folder `out/licenses` of the package. The icons are the
[Codicons](https://github.com/microsoft/vscode-codicons) of Microsoft, with the license
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
