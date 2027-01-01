// Generated from spec/ir.schema.json. A unit test keeps the two identical.
export const irSchema: Record<string, any> = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://kinema.dev/schemas/ir-1.0.0.json",
  "title": "Kinema IR 1.0.0 (beta)",
  "type": "object",
  "required": [
    "language",
    "spec",
    "duration",
    "scenes"
  ],
  "additionalProperties": false,
  "properties": {
    "language": {
      "const": "kinema"
    },
    "spec": {
      "const": "1.0.0"
    },
    "duration": {
      "type": "number",
      "minimum": 0
    },
    "scenes": {
      "type": "array",
      "minItems": 1,
      "items": {
        "$ref": "#/$defs/scene"
      }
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
      "pattern": "^[ma][0-9]+$"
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
          "$ref": "#/$defs/loop"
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
        },
        {
          "$ref": "#/$defs/fall_to"
        },
        {
          "$ref": "#/$defs/slide"
        },
        {
          "$ref": "#/$defs/shake"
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
            "direction": {
              "enum": [
                "left",
                "right",
                "up",
                "down"
              ],
              "description": "Omitted: right, which is counter-clockwise seen from above."
            },
            "angle": {
              "type": "number",
              "exclusiveMinimum": 0,
              "description": "Degrees covered. Omitted: rate x duration."
            },
            "climb": {
              "type": "number",
              "description": "Degrees gained in height on the way round; negative is down. Only with left and right."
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
    "loop": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "around",
            "direction",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "loop"
            },
            "around": {
              "type": "string"
            },
            "direction": {
              "enum": [
                "up",
                "down"
              ],
              "description": "Over the top, or underneath. One full turn: the camera is upside down half way and ends where it began."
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
            "lookAt": {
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
            "lookAt": {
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
            "lookAt": {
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
    },
    "fall_to": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "target",
            "unit"
          ],
          "properties": {
            "type": {
              "const": "fall_to"
            },
            "target": {
              "type": "string"
            },
            "rate": {
              "const": 9.81
            },
            "unit": {
              "const": "m/s2"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "slide": {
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
              "const": "slide"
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
    "shake": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "speed",
            "amplitude",
            "unit"
          ],
          "properties": {
            "type": {
              "const": "shake"
            },
            "speed": {
              "$ref": "#/$defs/speed"
            },
            "amplitude": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "unit": {
              "const": "m"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "move_to": {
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
              "const": "move_to"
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
    "spin": {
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
              "const": "spin"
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
    "show": {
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
              "const": "show"
            },
            "duration": {
              "const": 0
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "hide": {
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
              "const": "hide"
            },
            "duration": {
              "const": 0
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "drop_to": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "target",
            "unit"
          ],
          "properties": {
            "type": {
              "const": "drop_to"
            },
            "target": {
              "type": "string"
            },
            "rate": {
              "const": 9.81
            },
            "unit": {
              "const": "m/s2"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "bounce": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "height",
            "hops",
            "unit"
          ],
          "properties": {
            "type": {
              "const": "bounce"
            },
            "height": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "hops": {
              "type": "integer",
              "minimum": 1
            },
            "unit": {
              "const": "m"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "wobble": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "angle",
            "swings",
            "unit"
          ],
          "properties": {
            "type": {
              "const": "wobble"
            },
            "angle": {
              "type": "number",
              "exclusiveMinimum": 0
            },
            "swings": {
              "type": "integer",
              "minimum": 1
            },
            "unit": {
              "const": "deg"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "scale": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "verb",
            "from",
            "to",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "scale"
            },
            "verb": {
              "enum": [
                "grow",
                "shrink"
              ]
            },
            "from": {
              "type": "number",
              "minimum": 0,
              "maximum": 1000
            },
            "to": {
              "type": "number",
              "minimum": 0,
              "maximum": 1000
            },
            "unit": {
              "const": "%"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "level": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "verb",
            "from",
            "to",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "level"
            },
            "verb": {
              "enum": [
                "dim",
                "brighten"
              ]
            },
            "from": {
              "type": "number",
              "minimum": 0,
              "maximum": 400
            },
            "to": {
              "type": "number",
              "minimum": 0,
              "maximum": 400
            },
            "unit": {
              "const": "%"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "play": {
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
              "const": "play"
            },
            "duration": {
              "const": 0
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "stop": {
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
              "const": "stop"
            },
            "duration": {
              "const": 0
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "volume": {
      "allOf": [
        {
          "$ref": "#/$defs/common"
        },
        {
          "required": [
            "type",
            "from",
            "to",
            "unit",
            "ease"
          ],
          "properties": {
            "type": {
              "const": "volume"
            },
            "from": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            },
            "to": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            },
            "unit": {
              "const": "%"
            },
            "ease": {
              "$ref": "#/$defs/ease"
            }
          }
        }
      ],
      "unevaluatedProperties": false
    },
    "object_action": {
      "oneOf": [
        {
          "$ref": "#/$defs/move_to"
        },
        {
          "$ref": "#/$defs/spin"
        },
        {
          "$ref": "#/$defs/show"
        },
        {
          "$ref": "#/$defs/hide"
        },
        {
          "$ref": "#/$defs/drop_to"
        },
        {
          "$ref": "#/$defs/bounce"
        },
        {
          "$ref": "#/$defs/wobble"
        },
        {
          "$ref": "#/$defs/scale"
        }
      ]
    },
    "light_action": {
      "$ref": "#/$defs/level"
    },
    "sound_action": {
      "oneOf": [
        {
          "$ref": "#/$defs/play"
        },
        {
          "$ref": "#/$defs/stop"
        },
        {
          "$ref": "#/$defs/volume"
        }
      ]
    },
    "scene": {
      "type": "object",
      "required": [
        "name",
        "start",
        "end",
        "duration",
        "transition",
        "anchors",
        "camera"
      ],
      "additionalProperties": false,
      "properties": {
        "name": {
          "type": "string",
          "minLength": 1
        },
        "world": {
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
        },
        "transition": {
          "oneOf": [
            {
              "type": "object",
              "required": [
                "type",
                "duration"
              ],
              "additionalProperties": false,
              "properties": {
                "type": {
                  "const": "cut"
                },
                "duration": {
                  "const": 0
                }
              }
            },
            {
              "type": "object",
              "required": [
                "type",
                "duration"
              ],
              "additionalProperties": false,
              "properties": {
                "type": {
                  "const": "fade"
                },
                "duration": {
                  "type": "number",
                  "exclusiveMinimum": 0
                }
              }
            }
          ]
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
              "items": {
                "$ref": "#/$defs/move"
              }
            }
          }
        },
        "objects": {
          "type": "object",
          "additionalProperties": {
            "type": "object",
            "required": [
              "visible",
              "actions"
            ],
            "additionalProperties": false,
            "properties": {
              "at": {
                "type": "string"
              },
              "visible": {
                "type": "boolean"
              },
              "actions": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/object_action"
                }
              }
            }
          }
        },
        "lights": {
          "type": "object",
          "additionalProperties": {
            "type": "object",
            "required": [
              "level",
              "actions"
            ],
            "additionalProperties": false,
            "properties": {
              "level": {
                "type": "number",
                "minimum": 0,
                "maximum": 400
              },
              "actions": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/light_action"
                }
              }
            }
          }
        },
        "sounds": {
          "type": "object",
          "additionalProperties": {
            "type": "object",
            "required": [
              "volume",
              "actions"
            ],
            "additionalProperties": false,
            "properties": {
              "volume": {
                "type": "number",
                "minimum": 0,
                "maximum": 100
              },
              "actions": {
                "type": "array",
                "items": {
                  "$ref": "#/$defs/sound_action"
                }
              }
            }
          }
        },
        "events": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "type",
              "name",
              "time"
            ],
            "additionalProperties": false,
            "properties": {
              "type": {
                "enum": [
                  "cue",
                  "wait"
                ]
              },
              "name": {
                "type": "string"
              },
              "time": {
                "type": "number",
                "minimum": 0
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
        }
      }
    }
  }
};
