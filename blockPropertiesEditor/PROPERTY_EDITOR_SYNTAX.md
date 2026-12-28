# Block property editor syntax

Block properties keep the existing shape:

```json
{
  "type": "double",
  "value": 0.25
}
```

The editor accepts the property options below either directly beside `type` and
`value`, or inside a `metadata` object. Direct options take precedence when
both forms are present. Existing properties that only use `type` and `value`
remain valid.

## Common metadata

| Option | Type | Purpose |
| --- | --- | --- |
| `label` | string | Human-readable field label; defaults to the property key. |
| `description` | string | Tooltip/help text for the field. |
| `readonly` | boolean | Prevents editing the value. |
| `min`, `max` | number | Numeric bounds for numeric inputs and numeric collections. The result of the expressions is checked too, by the toolkit. |
| `unit` | string | Unit displayed beside the editor. |
| `visibleWhen` | object | Shows the property only when other properties have the given values. |

Example using nested metadata:

```json
{
  "type": "double",
  "value": 0.25,
  "metadata": {
    "label": "Time step",
    "description": "Integration step size",
    "min": 0.001,
    "max": 10,
    "unit": "s"
  }
}
```

The same options can be written at the top level:

```json
{
  "type": "double",
  "value": 0.25,
  "label": "Time step",
  "min": 0.001,
  "max": 10,
  "unit": "s"
}
```

### Conditional properties

`visibleWhen` has the names of other properties and the values that they must
have. If there are several, all of them must match. An array accepts any of its
values:

```json
{
  "type": "code",
  "value": "",
  "metadata": {
    "visibleWhen": {
      "CustomPlot": true,
      "PlotFormat": ["interactive", "static"]
    }
  }
}
```

Hidden properties keep their value and are saved with the block. If the value of
the other property is an expression, the property is shown, as only the toolkit
knows the result.

## Supported property types

| `type` | Editor | Saved value |
| --- | --- | --- |
| `bool` | Checkbox, or an expression | Boolean, or expression string |
| `int` | Text input for an integer number or an expression | Number, or expression string |
| `float`, `double` | Text input for a number or an expression | Number, or expression string |
| `string` or an unknown scalar type | Single-line text input | String |
| `multiline` | Multiline text area | String |
| `expression` | Multiline text area | String |
| `enum` | Dropdown, or a text with expressions | Selected option string, or text with `${}` |
| `file`, `directory` | Text input with native VS Code picker | Path string |
| `color` | Color input | Color string such as `#336699` |
| `code` | Monaco editor and language dropdown | Source string and `language` |
| `int[]`, `float[]`, `double[]`, `string[]`, `bool[]` | Typed editable list | Typed array |
| `enum[]` | Editable list of dropdowns | String array |
| `file[]`, `directory[]` | Editable list of paths with pickers | String array |
| `matrix<int>`, `matrix<double>` | Editable matrix, or a single expression | Array of row arrays, or expression string |
| `vector<int>`, `vector<double>` | Editable numeric list, or a single expression | Number array, or expression string |

### Expressions

Numeric properties accept Python expressions, such as `2*pi*f`. They can use the
variables of the initialization script, `np`, `math`, `pi`, `inf`, and the usual
functions, like `sin`, `sqrt` or `exp`. A plain number is saved as a number, and
any other text is saved as a string that the toolkit evaluates.

Each item of a numeric array or matrix can be an expression. With **Edit as
expression**, the whole array or matrix is a single one, such as `np.eye(3)`:

```json
{
  "A": { "type": "matrix<double>", "value": "A.tolist()" },
  "B": { "type": "matrix<double>", "value": [["1/tau"], [0]] }
}
```

The errors of the expressions are shown on the properties window while editing.

The text of `string`, `enum`, `file`, `directory` and `color`, and of their arrays,
is used as it is, except for the expressions inside of `${}`: `${name}.csv` uses the
variable `name`. `$${` is the text `${`. In a dropdown, choose **Expression…** to
write it. The rest of the types, like `code`, are never evaluated.

A `bool` is a checkbox, or an expression without `${}`, like the numbers, after
clicking on **Edit as expression**.

### Enumerations

`options` is required for a dropdown. Options may be strings or objects with
separate display labels and stored values:

```json
{
  "type": "enum",
  "value": "rk4",
  "options": [
    { "label": "Euler", "value": "euler" },
    { "label": "Runge–Kutta 4", "value": "rk4" }
  ]
}
```

An existing value not listed in `options` is kept as a selectable legacy
option, so opening and applying an older document does not silently replace
it.

### Arrays and vectors

The legacy `elementType[]` syntax remains supported. Entries are validated and
serialized according to their element type:

```json
{
  "type": "double[]",
  "value": [0.1, 0.2],
  "min": 0,
  "max": 1
}
```

`enum[]` uses the same `options` metadata as `enum`. `file[]` and
`directory[]` may use `filters`, with VS Code open-dialog extension filters:

```json
{
  "type": "file[]",
  "value": ["models/plant.fmu"],
  "filters": {
    "FMU files": ["fmu"],
    "All files": ["*"]
  }
}
```

Vectors are represented as JSON arrays. `itemType` can be used if the type is
written simply as `vector`:

```json
{
  "type": "vector",
  "itemType": "double",
  "value": [1.0, 2.0, 3.0]
}
```

Matrices are arrays of rows. The editor allows rows and columns to be added
and rows to be removed:

```json
{
  "type": "matrix<double>",
  "value": [
    [1, 0],
    [0, 1]
  ]
}
```

### File and directory paths

Path pickers are handled by the VS Code extension host, not by the webview.
Selected paths are stored relative to the `.pslk` document's directory, which
keeps documents portable within a workspace. `filters` is optional and applies
to file pickers.

### Code

Use `type: "code"` and provide an initial language. The language dropdown
selection is saved back as the property's `language` field:

```json
{
  "type": "code",
  "value": "def initialize():\n    return 0",
  "language": "python"
}
```

Available bundled language modes are Python, JavaScript, TypeScript, JSON,
HTML, CSS, YAML, SQL, shell, C++, and plain text (`plaintext`). Monaco provides
editor features locally in the webview. Built-in diagnostics are available for
languages whose Monaco language service supports them. Python has syntax
highlighting, but this editor does not currently run a Python syntax checker or
connect to Pylance.

The preview of the block is not updated at every key while code is edited. It is
updated when the code editor loses the focus, with the **Update plot** button,
and every 5 seconds if the code changed. The errors of these periodic updates
are not shown, as the code can be half written.

## Keyboard behavior

Pressing Enter while a single-line input, dropdown, or checkbox is focused
applies the changes and closes the properties window. Enter remains a newline
inside `multiline` and `expression` fields and works normally inside the code
editor. The visible **Apply** and **Apply & Close** buttons remain available.

## Deferred and unsupported values

There is not yet a structured JSON/object editor. Object-valued properties
without a supported structured type are displayed read-only so an Apply does
not convert the object to a string. Unknown scalar types continue to use a
single-line text input for compatibility.
