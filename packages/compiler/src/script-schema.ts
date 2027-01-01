// Generated from spec/script.schema.json. A unit test keeps the two identical.
export const scriptSchema: Record<string, any> = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://kinema.dev/schemas/script-1.0.0.json",
  "title": "Kinema script, structured form",
  "description": "A Kinema script as JSON, for models that produce structured output. It converts to Kinema source text line for line.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "scenes"
  ],
  "properties": {
    "scenes": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "name",
          "world",
          "transition",
          "anchors",
          "objects",
          "lights",
          "sounds",
          "camera",
          "noCuts",
          "timeline"
        ],
        "properties": {
          "name": {
            "type": "string"
          },
          "world": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          },
          "transition": {
            "anyOf": [
              {
                "type": "object",
                "additionalProperties": false,
                "required": [
                  "type",
                  "seconds"
                ],
                "properties": {
                  "type": {
                    "enum": [
                      "cut",
                      "fade"
                    ]
                  },
                  "seconds": {
                    "anyOf": [
                      {
                        "type": "number"
                      },
                      {
                        "type": "null"
                      }
                    ]
                  }
                }
              },
              {
                "type": "null"
              }
            ],
            "description": "How this scene replaces the previous one. null in the first scene."
          },
          "anchors": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "name",
                "x",
                "y",
                "z"
              ],
              "properties": {
                "name": {
                  "type": "string"
                },
                "x": {
                  "type": "number"
                },
                "y": {
                  "type": "number"
                },
                "z": {
                  "type": "number"
                }
              }
            },
            "description": "Named points in meters, y up. The only place coordinates appear."
          },
          "objects": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "name",
                "at"
              ],
              "properties": {
                "name": {
                  "type": "string"
                },
                "at": {
                  "anyOf": [
                    {
                      "type": "string"
                    },
                    {
                      "type": "null"
                    }
                  ]
                }
              }
            }
          },
          "lights": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "name",
                "percent"
              ],
              "properties": {
                "name": {
                  "type": "string"
                },
                "percent": {
                  "anyOf": [
                    {
                      "type": "number"
                    },
                    {
                      "type": "null"
                    }
                  ]
                }
              }
            }
          },
          "sounds": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "name",
                "percent"
              ],
              "properties": {
                "name": {
                  "type": "string"
                },
                "percent": {
                  "anyOf": [
                    {
                      "type": "number"
                    },
                    {
                      "type": "null"
                    }
                  ]
                }
              }
            }
          },
          "camera": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "fov",
              "at",
              "lookAt"
            ],
            "properties": {
              "fov": {
                "anyOf": [
                  {
                    "type": "number"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "at": {
                "type": "string"
              },
              "lookAt": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              }
            }
          },
          "noCuts": {
            "type": "boolean"
          },
          "timeline": {
            "type": "array",
            "items": {
              "anyOf": [
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "seconds"
                  ],
                  "properties": {
                    "do": {
                      "const": "hold"
                    },
                    "seconds": {
                      "type": "number"
                    }
                  },
                  "description": "Let time pass."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "name"
                  ],
                  "properties": {
                    "do": {
                      "const": "cue"
                    },
                    "name": {
                      "type": "string"
                    }
                  },
                  "description": "Mark this moment for the host application."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "event"
                  ],
                  "properties": {
                    "do": {
                      "const": "wait"
                    },
                    "event": {
                      "type": "string"
                    }
                  },
                  "description": "Stop until the host signals this event."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "to",
                    "lookAt"
                  ],
                  "properties": {
                    "do": {
                      "const": "cut"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "to": {
                      "type": "string"
                    },
                    "lookAt": {
                      "anyOf": [
                        {
                          "type": "string"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    }
                  },
                  "description": "Camera: jump to an anchor, optionally re-aiming."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "enum": [
                        "push in",
                        "pull out"
                      ]
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "speed": {
                      "enum": [
                        "slowly",
                        "medium",
                        "fast"
                      ]
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: move towards or away from what it looks at."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "direction",
                    "around",
                    "degrees",
                    "rising",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "orbit"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "direction": {
                      "enum": [
                        "right",
                        "left",
                        "up",
                        "down"
                      ],
                      "description": "Which way the camera goes: to its right or left, or up over the top or down below."
                    },
                    "around": {
                      "type": "string"
                    },
                    "degrees": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "How far around: 90 is a quarter circle, 360 a full one. With degrees, give either speed or seconds and null for the other. null: speed and seconds decide."
                    },
                    "rising": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "Degrees gained in height on the way round, for a spiral; negative goes down. null for up and down, and for a level circle."
                    },
                    "speed": {
                      "anyOf": [
                        {
                          "enum": [
                            "slowly",
                            "medium",
                            "fast"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "seconds": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: circle an anchor, sideways, over the top, or in a spiral."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "direction",
                    "around",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "loop"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "direction": {
                      "enum": [
                        "up",
                        "down"
                      ],
                      "description": "Over the top, or underneath. Always one full turn, upside down half way, back to where it began. Give either speed or seconds and null for the other."
                    },
                    "around": {
                      "type": "string"
                    },
                    "speed": {
                      "anyOf": [
                        {
                          "enum": [
                            "slowly",
                            "medium",
                            "fast"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "seconds": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: circle an anchor, sideways, over the top, or in a spiral."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "direction",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "pan"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "direction": {
                      "enum": [
                        "left",
                        "right"
                      ]
                    },
                    "speed": {
                      "enum": [
                        "slowly",
                        "medium",
                        "fast"
                      ]
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: turn left or right."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "direction",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "tilt"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "direction": {
                      "enum": [
                        "up",
                        "down"
                      ]
                    },
                    "speed": {
                      "enum": [
                        "slowly",
                        "medium",
                        "fast"
                      ]
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: turn up or down."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "direction",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "zoom"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "direction": {
                      "enum": [
                        "in",
                        "out"
                      ]
                    },
                    "speed": {
                      "enum": [
                        "slowly",
                        "medium",
                        "fast"
                      ]
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: change field of view."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "to",
                    "lookAt",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "enum": [
                        "fly to",
                        "rise to",
                        "descend to"
                      ]
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "to": {
                      "type": "string"
                    },
                    "lookAt": {
                      "anyOf": [
                        {
                          "type": "string"
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "What the camera looks at when it arrives; it turns there on the way. null: what it looks at now."
                    },
                    "speed": {
                      "anyOf": [
                        {
                          "enum": [
                            "slowly",
                            "medium",
                            "fast"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "seconds": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: travel to an anchor. Give speed or seconds, and null for the other."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "object",
                    "to",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "move"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "object": {
                      "type": "string"
                    },
                    "to": {
                      "type": "string"
                    },
                    "speed": {
                      "anyOf": [
                        {
                          "enum": [
                            "slowly",
                            "medium",
                            "fast"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "seconds": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Object: travel to an anchor. Give speed or seconds, and null for the other."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "object",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "spin"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "object": {
                      "type": "string"
                    },
                    "speed": {
                      "enum": [
                        "slowly",
                        "medium",
                        "fast"
                      ]
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Object: turn about the vertical axis."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "object"
                  ],
                  "properties": {
                    "do": {
                      "enum": [
                        "show",
                        "hide"
                      ]
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "object": {
                      "type": "string"
                    }
                  },
                  "description": "Object: make visible or invisible."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "light",
                    "percent",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "enum": [
                        "dim",
                        "brighten"
                      ]
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "light": {
                      "type": "string"
                    },
                    "percent": {
                      "type": "number"
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Light: change level to a percentage of its authored intensity."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "sound"
                  ],
                  "properties": {
                    "do": {
                      "enum": [
                        "play",
                        "stop"
                      ]
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "sound": {
                      "type": "string"
                    }
                  },
                  "description": "Sound: start or stop."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "sound",
                    "percent",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "fade"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "sound": {
                      "type": "string"
                    },
                    "percent": {
                      "type": "number"
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Sound: change volume."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "to",
                    "seconds"
                  ],
                  "properties": {
                    "do": {
                      "const": "fall to"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "to": {
                      "type": "string"
                    },
                    "seconds": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null lets gravity decide how long the fall takes."
                    }
                  },
                  "description": "Camera: fall to a lower anchor, speeding up like a real fall."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "direction",
                    "speed",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "const": "slide"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "direction": {
                      "enum": [
                        "left",
                        "right"
                      ]
                    },
                    "speed": {
                      "enum": [
                        "slowly",
                        "medium",
                        "fast"
                      ]
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Camera: move sideways without turning."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "speed",
                    "seconds"
                  ],
                  "properties": {
                    "do": {
                      "const": "shake"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "speed": {
                      "enum": [
                        "slowly",
                        "medium",
                        "fast"
                      ],
                      "description": "How hard: slowly is gentle, fast is violent."
                    },
                    "seconds": {
                      "type": "number"
                    }
                  },
                  "description": "Camera: shake, then settle back exactly where it was."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "object",
                    "to",
                    "seconds"
                  ],
                  "properties": {
                    "do": {
                      "const": "drop"
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "object": {
                      "type": "string"
                    },
                    "to": {
                      "type": "string"
                    },
                    "seconds": {
                      "anyOf": [
                        {
                          "type": "number"
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null lets gravity decide how long the fall takes."
                    }
                  },
                  "description": "Object: fall to a lower anchor, speeding up like a real fall."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "object",
                    "seconds"
                  ],
                  "properties": {
                    "do": {
                      "enum": [
                        "bounce",
                        "wobble"
                      ]
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "object": {
                      "type": "string"
                    },
                    "seconds": {
                      "type": "number"
                    }
                  },
                  "description": "Object: bounce up and down on the spot, or wobble from side to side. It ends as it began."
                },
                {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "do",
                    "meanwhile",
                    "object",
                    "percent",
                    "seconds",
                    "ease"
                  ],
                  "properties": {
                    "do": {
                      "enum": [
                        "grow",
                        "shrink"
                      ]
                    },
                    "meanwhile": {
                      "type": "boolean",
                      "description": "true: start together with the most recent step that has meanwhile false, instead of after it."
                    },
                    "object": {
                      "type": "string"
                    },
                    "percent": {
                      "type": "number",
                      "description": "Size to reach. 100 is the object's normal size."
                    },
                    "seconds": {
                      "type": "number"
                    },
                    "ease": {
                      "anyOf": [
                        {
                          "enum": [
                            "ease",
                            "linear",
                            "ease in",
                            "ease out",
                            "snap"
                          ]
                        },
                        {
                          "type": "null"
                        }
                      ],
                      "description": "null means the default, ease."
                    }
                  },
                  "description": "Object: change size."
                }
              ]
            }
          }
        }
      }
    }
  }
};
