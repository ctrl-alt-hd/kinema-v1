// Copy of spec/ir.schema.json, embedded so the compiler runs without file access
// (browsers, bundlers). A unit test asserts it is identical to the spec file.
export const irSchema: Record<string, any> = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://kinema.dev/schemas/ir-0.1.0.json",
  "title": "Kinema IR 0.1.0",
  "type": "object",
  "required": [
    "language",
    "spec",
    "scene",
    "anchors",
    "camera",
    "duration"
  ],
  "additionalProperties": false,
  "properties": {
    "language": {
      "const": "kinema"
    },
    "spec": {
      "const": "0.1.0"
    },
    "scene": {
      "type": "string",
      "minLength": 1
    },
    "world": {
      "type": "string"
    },
    "anchors": {
      "type": "object",
      "minProperties": 1,
      "additionalProperties": {
        "type": "array",
        "items": {
          "type": "number"
        },
        "minItems": 3,
        "maxItems": 3
      }
    },
    "camera": {
      "type": "object",
      "required": [
        "fov",
        "start",
        "moves"
      ],
      "additionalProperties": false,
      "properties": {
        "fov": {
          "type": "number",
          "minimum": 10,
          "maximum": 120
        },
        "start": {
          "type": "object",
          "required": [
            "position"
          ],
          "additionalProperties": false,
          "properties": {
            "position": {
              "type": "string"
            },
            "lookAt": {
              "type": "string"
            }
          }
        },
        "moves": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/move"
          }
        }
      }
    },
    "constraints": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "noCuts": {
          "type": "boolean"
        }
      }
    },
    "duration": {
      "type": "number",
      "minimum": 0
    }
  },
  "$defs": {
    "speed": {
      "enum": [
        "slowly",
        "medium",
        "fast"
      ]
    },
    "ease": {
      "enum": [
        "smoothstep",
        "linear",
        "ease-in",
        "ease-out",
        "snap"
      ]
    },
    "id": {
      "type": "string",
      "pattern": "^m[0-9]+$"
    },
    "common": {
      "type": "object",
      "required": [
        "id",
        "type",
        "start",
        "end",
        "duration"
      ],
      "properties": {
        "id": {
          "$ref": "#/$defs/id"
        },
        "type": {
          "type": "string"
        },
        "start": {
          "type": "number",
          "minimum": 0
        },
        "end": {
          "type": "number",
          "minimum": 0
        },
        "duration": {
          "type": "number",
          "minimum": 0
        }
      }
    },
    "move": {
      "oneOf": [
        {
          "$ref": "#/$defs/push_in"
        },
        {
          "$ref": "#/$defs/pull_out"
        },
        {
          "$ref": "#/$defs/orbit"
        },
        {
          "$ref": "#/$defs/pan"
        },
        {
          "$ref": "#/$defs/tilt"
        },
        {
          "$ref": "#/$defs/zoom"
        },
        {
          "$ref": "#/$defs/fly_to"
        },
        {
          "$ref": "#/$defs/rise_to"
        },
        {
          "$ref": "#/$defs/descend_to"
        },
        {
          "$ref": "#/$defs/hold"
        },
        {
          "$ref": "#/$defs/cut"
        }
      ]
    },
    "push_in": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "speed",
            "rate",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "push_in"
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "fraction/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "pull_out": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "speed",
            "rate",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "pull_out"
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "fraction/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "orbit": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "around",
            "speed",
            "rate",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "orbit"
            },
            "around": {
              "type": "string"
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "deg/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "pan": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "direction",
            "speed",
            "rate",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "pan"
            },
            "direction": {
              "enum": [
                "left",
                "right"
              ]
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "deg/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "tilt": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "direction",
            "speed",
            "rate",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "tilt"
            },
            "direction": {
              "enum": [
                "up",
                "down"
              ]
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "deg/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "zoom": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "direction",
            "speed",
            "rate",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "zoom"
            },
            "direction": {
              "enum": [
                "in",
                "out"
              ]
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "deg/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "fly_to": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "target",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "fly_to"
            },
            "target": {
              "type": "string"
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "m/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "rise_to": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "target",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "rise_to"
            },
            "target": {
              "type": "string"
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "m/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "descend_to": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "target",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "descend_to"
            },
            "target": {
              "type": "string"
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "rate": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "m/s"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "hold": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type"
          ],
          "properties": {
            "type": {
              "const": "hold"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "cut": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "target"
          ],
          "properties": {
            "type": {
              "const": "cut"
            },
            "target": {
              "type": "string"
            },
            "lookAt": {
              "type": "string"
            },
            "duration": {
              "const": 0
            }
          }
        }
      ],
      "unevaluatedProperties": false
    }
  }
};
