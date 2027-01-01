// Kinema for Unity: skeleton. NOT COMPILED OR RUN. See README.md in this folder.
//
// Plays baked Kinema tracks (`kinema bake`) on a Unity camera and on the
// GameObjects, Lights and AudioSources whose names the script declares.
// Requires the package com.unity.nuget.newtonsoft-json.
//
// Kinema is right-handed, y up, meters. Unity is left-handed, y up, meters:
// a Kinema point (x, y, z) is the Unity point (x, y, -z), and a turn of +a
// degrees about the vertical axis in Kinema is -a degrees in Unity.

using System.Collections.Generic;
using Newtonsoft.Json.Linq;
using UnityEngine;

public class KinemaBakedPlayer : MonoBehaviour
{
    [Tooltip("Output of `kinema bake`, imported as a text asset.")]
    public TextAsset baked;
    public Camera targetCamera;
    public bool playOnStart = true;
    public bool loop;

    public float Time { get; private set; }
    public float Duration { get; private set; }
    public bool Playing { get; private set; }
    /// <summary>The event a `wait for` is stopped at, or null.</summary>
    public string WaitingFor { get; private set; }
    /// <summary>Declared names this scene does not have, e.g. "light key".</summary>
    public readonly List<string> Unbound = new List<string>();

    public event System.Action<string> Cue;
    public event System.Action<string> Wait;
    public event System.Action Ended;

    JObject data;
    readonly Dictionary<string, Transform> objects = new Dictionary<string, Transform>();
    readonly Dictionary<string, Light> lights = new Dictionary<string, Light>();
    readonly Dictionary<string, AudioSource> sounds = new Dictionary<string, AudioSource>();
    readonly Dictionary<string, (Vector3 position, float turn, bool active, Vector3 scale)> objectBase = new Dictionary<string, (Vector3, float, bool, Vector3)>();
    readonly Dictionary<string, float> lightBase = new Dictionary<string, float>();
    readonly HashSet<int> passed = new HashSet<int>();

    static Vector3 ToUnity(JToken p) => new Vector3((float)p[0], (float)p[1], -(float)p[2]);

    void Awake()
    {
        data = JObject.Parse(baked.text);
        if ((string)data["format"] != "kinema-baked") throw new System.ArgumentException("Not a Kinema baked-tracks file.");
        Duration = (float)data["duration"];
        if (targetCamera == null) targetCamera = Camera.main;

        // Bind every declared name once, and remember how each subject was found.
        foreach (var scene in data["scenes"])
        {
            foreach (var p in (JObject)scene["objects"]) Bind(p.Key, "object", objects, go => go.transform);
            foreach (var p in (JObject)scene["lights"]) Bind(p.Key, "light", lights, go => go.GetComponent<Light>());
            foreach (var p in (JObject)scene["sounds"]) Bind(p.Key, "sound", sounds, go => go.GetComponent<AudioSource>());
        }
        foreach (var o in objects) objectBase[o.Key] = (o.Value.position, o.Value.eulerAngles.y, o.Value.gameObject.activeSelf, o.Value.localScale);
        foreach (var l in lights) lightBase[l.Key] = l.Value.intensity;
        Apply();
    }

    void Bind<T>(string name, string kind, Dictionary<string, T> into, System.Func<GameObject, T> pick) where T : class
    {
        if (into.ContainsKey(name) || Unbound.Contains(kind + " " + name)) return;
        var go = GameObject.Find(name);
        var found = go != null ? pick(go) : null;
        if (found != null) into[name] = found; else Unbound.Add(kind + " " + name);
    }

    void Start() { if (playOnStart) Play(); }

    public void Play()
    {
        if (Time >= Duration) { Time = 0; passed.Clear(); }
        Playing = true;
    }

    public void Pause() { Playing = false; WaitingFor = null; }

    public void Seek(float t)
    {
        Time = Mathf.Clamp(t, 0, Duration);
        // Cues and gates at or after the new time act again.
        var events = (JArray)data["events"];
        passed.RemoveWhere(i => (float)events[i]["time"] >= Time);
        WaitingFor = null;
        Apply();
    }

    /// <summary>Opens the gate playback is stopped at, if it waits for this event.</summary>
    public bool Signal(string name)
    {
        if (WaitingFor != name) return false;
        WaitingFor = null;
        return true;
    }

    void Update()
    {
        if (!Playing || WaitingFor != null) return;
        float next = Time + UnityEngine.Time.deltaTime;

        // Events are in source order. Stop at the first gate on the way; report the cues before it.
        var events = (JArray)data["events"];
        for (int i = 0; i < events.Count; i++)
        {
            float at = (float)events[i]["time"];
            if (passed.Contains(i) || at < Time || at > Mathf.Min(next, Duration)) continue;
            passed.Add(i);
            string name = (string)events[i]["name"];
            if ((string)events[i]["type"] == "cue") { Cue?.Invoke(name); continue; }
            Time = at;
            WaitingFor = name;
            Apply();
            Wait?.Invoke(name);
            return;
        }

        Time = next;
        if (Time >= Duration)
        {
            if (loop && Duration > 0) { Time %= Duration; passed.Clear(); }
            else { Time = Duration; Playing = false; Apply(); Ended?.Invoke(); return; }
        }
        Apply();
    }

    /// <summary>Applies the state at Time: the two rows around it, blended.</summary>
    void Apply()
    {
        // A scene owns [start, end); the last scene also owns the final instant.
        var scenes = (JArray)data["scenes"];
        int s = 0;
        while (s < scenes.Count - 1 && Time >= (float)scenes[s]["end"]) s++;
        var scene = scenes[s];
        float local = Time - (float)scene["start"];
        var times = (JArray)scene["times"];
        int k = 0;
        while (k < times.Count - 2 && (float)times[k + 1] <= local) k++;
        int k1 = Mathf.Min(k + 1, times.Count - 1);
        float span = (float)times[k1] - (float)times[k];
        float u = span > 0 ? Mathf.Clamp01((local - (float)times[k]) / span) : 0;

        var cam = scene["camera"];
        Vector3 position = Vector3.Lerp(ToUnity(cam["position"][k]), ToUnity(cam["position"][k1]), u);
        Vector3 target = Vector3.Lerp(ToUnity(cam["target"][k]), ToUnity(cam["target"][k1]), u);
        // Only a scene with a loop says what is up in the picture.
        Vector3 up = cam["up"] == null ? Vector3.up : Vector3.Lerp(ToUnity(cam["up"][k]), ToUnity(cam["up"][k1]), u);
        targetCamera.transform.position = position;
        if ((target - position).sqrMagnitude > 1e-12f) targetCamera.transform.LookAt(target, up);
        // Kinema's field of view is vertical, as Unity's is.
        targetCamera.fieldOfView = Mathf.Lerp((float)cam["fov"][k], (float)cam["fov"][k1], u);

        foreach (var o in objects)
        {
            var b = objectBase[o.Key];
            var track = scene["objects"][o.Key];
            // A subject this scene does not declare goes back to how it was found.
            if (track == null) { o.Value.position = b.position; SetTurn(o.Value, b.turn); o.Value.localScale = b.scale; o.Value.gameObject.SetActive(b.active); continue; }
            var p0 = track["position"][k]; var p1 = track["position"][k1];
            if (p0.Type != JTokenType.Null && p1.Type != JTokenType.Null) o.Value.position = Vector3.Lerp(ToUnity(p0), ToUnity(p1), u);
            else if (p0.Type != JTokenType.Null) o.Value.position = ToUnity(p0);
            else o.Value.position = b.position;
            SetTurn(o.Value, b.turn - Mathf.Lerp((float)track["rotation"][k], (float)track["rotation"][k1], u));
            // Size is a percentage of the size the object was found with.
            o.Value.localScale = b.scale * (Mathf.Lerp((float)track["scale"][k], (float)track["scale"][k1], u) / 100f);
            // Visibility is a step: the row at or before now decides.
            o.Value.gameObject.SetActive((bool)track["visible"][k]);
        }
        foreach (var l in lights)
        {
            var track = scene["lights"][l.Key];
            float level = track == null ? 100f : Mathf.Lerp((float)track["level"][k], (float)track["level"][k1], u);
            l.Value.intensity = lightBase[l.Key] * level / 100f;
        }
        foreach (var a in sounds)
        {
            var track = scene["sounds"][a.Key];
            bool shouldPlay = false; float offset = 0;
            if (track != null)
            {
                a.Value.volume = Mathf.Lerp((float)track["volume"][k], (float)track["volume"][k1], u) / 100f;
                foreach (var play in track["plays"])
                {
                    float start = (float)play["start"];
                    bool open = play["end"].Type == JTokenType.Null || local < (float)play["end"];
                    if (local >= start && open) { shouldPlay = true; offset = local - start; }
                }
            }
            // Sound runs in real time, so it only plays while the player does.
            shouldPlay &= Playing;
            if (shouldPlay && !a.Value.isPlaying) { a.Value.time = a.Value.clip != null ? Mathf.Min(offset, a.Value.clip.length) : 0; a.Value.Play(); }
            if (!shouldPlay && a.Value.isPlaying) a.Value.Stop();
        }
    }

    static void SetTurn(Transform t, float y) { var e = t.eulerAngles; t.eulerAngles = new Vector3(e.x, y, e.z); }

    void OnDestroy()
    {
        foreach (var o in objects) { var b = objectBase[o.Key]; o.Value.position = b.position; SetTurn(o.Value, b.turn); o.Value.localScale = b.scale; o.Value.gameObject.SetActive(b.active); }
        foreach (var l in lights) l.Value.intensity = lightBase[l.Key];
        foreach (var a in sounds) a.Value.Stop();
    }
}
