# Change Log

All notable changes to the "pysyslink-editor" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [0.4.1]

- The branches of the links have a dot, to distinguish them from the links that cross
- The package has the licenses of the libraries that it includes, in the folder `out/licenses`

## [0.4.0]

- The log messages are in the output channel "PySysLink". The settings `pysyslink.log.level` and `pysyslink.log.topics` choose which ones are shown, also in the simulations. They need a version of the toolkit with the option `--log-level`
- Double click on an empty place of the diagram searches a block of the palette and inserts it there. The best match is highlighted, and inserted with Enter
- Own menu with the right click on the diagram, and `Ctrl+X` and `Ctrl+A`
- Duplicate the selection with `Ctrl+D`, or dragging it with `Ctrl` pressed
- `Shift` and double click on a link selects all of it
- Pasted blocks keep their name when it was the same as their id
- Submodels: systems in their own `.spslk` file, that are used as a block with parameters. They need a version of the toolkit with submodels
- Enumerations and booleans can be expressions in the properties window
- The new input and output ports have the next free index
- The document is only marked as modified when something of the diagram changes
- The blocks whose expressions can not be evaluated show them as they are written, and their errors are in the properties window. They are drawn again when the initialization script is saved
- An error of a block is shown once, instead of after each change of the diagram
- The properties window opens faster: it does not wait for the plot, and the code editor is only loaded for the blocks with code
- Each block has only one properties window, and a double click on the block returns to it. It is closed with the editor of its document
- Applying the properties of a block only changes what was edited in the window, so a block that was moved meanwhile stays where it is
- Button in the editor of a submodel to go back to the system that uses it
- The simulation options and the toolkit configuration are optional, like the initialization script: a new model has the installed blocks and can be simulated. They need a version of the toolkit with default simulation options
- The files `simulation_options.yaml`, `init_script.py` and `toolkit_config.yaml` in the folder of a model are used automatically, if it does not have other ones selected. A button of the toolbar stops using a selected file
- The palette and the blocks are updated when the toolkit configuration is saved
- The model is saved before it is simulated
- "Show hidden blocks" is at the bottom of the palette
- The messages about a block have its name, its type and its id: `'speed' (Integrator, id 5ogS...)`
- The simulations run with the Python interpreter selected in VS Code, like the palette, and not with the `pysyslink` that the terminal finds
- `goto` and `from` blocks, that connect blocks without drawing the link. They have a new block shape, `tag`
- "Create subsystem from selection", in the menu of the right click or with `Ctrl+G`. The links that cross its border get their ports
- The name of a subsystem is like the one of a block: it is shown once, in the same place and readable in any rotation, and it is changed with a double click on it or with "Rename". The buttons to navigate between subsystems also show it, instead of the id
- The names of the blocks and the subsystems can be a little wider than them before they are cut
- The selected links have the same color and dashed line as the selected blocks, and smaller nodes between their segments. The arrow that links two ports that face each other has the blue of the selections
- The links are also drawn with the high contrast themes
- The text of the triangles, like the one of the gain, has more space before it is split in lines
- The free ports and the free starts of the links have the same size, the names of the blocks have more contrast in the light theme, and "Reset zoom" has its own icon
- The information that a block shows in the properties window, like the one of the FMU blocks, has the colors of the theme
- The new property "Plot theme" of the scopes draws them with the colors of the theme of VS Code, that is the default, or always with light or dark ones. It needs a new version of the toolkit
- "Edit as expression" is a small link in the properties window, instead of a button, and the buttons of the lists, matrices and paths are gray
- The columns of a matrix can be removed in the properties window
- Notes: texts on the diagram, with LaTeX equations, that are edited with a double click. They are handled as the blocks, and they need a version of the toolkit with the block `note`
- The plots of the scopes that are open are drawn again when a simulation ends, also if it is run in a terminal. It needs a new version of the toolkit
- The arrow keys move the selection one step of the grid, or one pixel if the grid is not active
- Links can have a name, that is written with a double click on them, with LaTeX equations. It can be dragged to other places next to its link: the middle of each segment, the source and the targets, at both sides. A new version of the toolkit shows the names in the legends of the scopes. The previous versions of the extension remove the name when they change the link
- The ports only have a label if their block defines it, instead of "In 1" or "Out 1". Their number, label and type are shown when the mouse is over them
