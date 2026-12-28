# Change Log

All notable changes to the "pysyslink-editor" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

- Initial release
- The log messages are in the output channel "PySysLink". The settings `pysyslink.log.level` and `pysyslink.log.topics` choose which ones are shown, also in the simulations. They need a version of the toolkit with the option `--log-level`
- Double click on an empty place of the diagram searches a block of the palette and inserts it there
- Own menu with the right click on the diagram, and `Ctrl+X` and `Ctrl+A`
- Duplicate the selection with `Ctrl+D`, or dragging it with `Ctrl` pressed
- Double click on a link selects all of it
- Pasted blocks keep their name when it was the same as their id
- Submodels: systems in their own `.spslk` file, that are used as a block with parameters. They need a version of the toolkit with submodels
- Enumerations and booleans can be expressions in the properties window
- The new input and output ports have the next free index
- The document is only marked as modified when something of the diagram changes
- The blocks whose expressions can not be evaluated show them as they are written, and their errors are in the properties window. They are drawn again when the initialization script is saved
- An error of a block is shown once, instead of after each change of the diagram
