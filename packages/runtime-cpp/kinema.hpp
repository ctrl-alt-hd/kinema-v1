// Kinema for C++: plays a compiled Kinema script. One header, C++17, standard library only.
//
// A compiled script (`kinema compile shot.kinema -o shot.ir.json`) is a function from time to
// state: where the camera is, and how each object, light and sound stands. This header is that
// function. What you do with the state is up to your program: move a camera in an engine, draw a
// frame, write keyframes.
//
//     #include "kinema.hpp"
//     kinema::Sampler movie = kinema::Sampler::fromFile("shot.ir.json");
//     kinema::Sample s = movie.sampleAt(1.5);          // seconds
//     s.camera.position;                               // {x, y, z} in meters, y up
//     s.camera.target;                                 // the point it looks at
//     s.camera.fov;                                    // vertical field of view, degrees
//     s.objects.at("door").rotation;                   // degrees about the vertical axis
//
// This is a level 2 adapter (spec/ADAPTERS.md): it computes every value itself from the IR, with
// the arithmetic of the reference runtime (packages/runtime, packages/compiler/src/geometry.ts).

#ifndef KINEMA_HPP
#define KINEMA_HPP

#include <array>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <functional>
#include <algorithm>
#include <initializer_list>
#include <map>
#include <memory>
#include <optional>
#include <sstream>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace kinema {

// ---- a small JSON reader and writer: just enough for IR and baked tracks ----------------------

class Json {
 public:
  enum class Type { Null, Bool, Number, String, Array, Object };
  Type type = Type::Null;
  bool boolean = false;
  double number = 0;
  std::string string;
  std::vector<Json> items;
  std::vector<std::pair<std::string, Json>> members;  // in the order they were written

  Json() = default;
  Json(bool b) : type(Type::Bool), boolean(b) {}
  Json(double n) : type(Type::Number), number(n) {}
  Json(int n) : type(Type::Number), number(n) {}
  Json(const char* s) : type(Type::String), string(s) {}
  Json(std::string s) : type(Type::String), string(std::move(s)) {}
  static Json array() { Json j; j.type = Type::Array; return j; }
  static Json object() { Json j; j.type = Type::Object; return j; }

  bool isNull() const { return type == Type::Null; }
  bool has(const std::string& key) const { return find(key) != nullptr; }
  const Json* find(const std::string& key) const {
    for (const auto& m : members) if (m.first == key) return &m.second;
    return nullptr;
  }
  const Json& at(const std::string& key) const {
    if (const Json* j = find(key)) return *j;
    throw std::runtime_error("Kinema: the compiled script has no \"" + key + "\" where one is needed.");
  }
  double num(const std::string& key) const { return at(key).number; }
  double num(const std::string& key, double otherwise) const { const Json* j = find(key); return j ? j->number : otherwise; }
  const std::string& str(const std::string& key) const { return at(key).string; }
  std::string str(const std::string& key, const std::string& otherwise) const { const Json* j = find(key); return j && j->type == Type::String ? j->string : otherwise; }
  void set(const std::string& key, Json value) { members.emplace_back(key, std::move(value)); }
  void push(Json value) { items.push_back(std::move(value)); }

  static Json parse(const std::string& text) {
    size_t at = 0;
    Json value = read(text, at);
    skip(text, at);
    if (at != text.size()) throw std::runtime_error("Kinema: unexpected text after the end of the JSON.");
    return value;
  }

  std::string dump() const { std::string out; write(out); return out; }

 private:
  static void skip(const std::string& t, size_t& at) { while (at < t.size() && (t[at] == ' ' || t[at] == '\n' || t[at] == '\r' || t[at] == '\t')) at++; }
  static void utf8(std::string& out, unsigned code) {
    if (code < 0x80) out += char(code);
    else if (code < 0x800) { out += char(0xC0 | (code >> 6)); out += char(0x80 | (code & 0x3F)); }
    else if (code < 0x10000) { out += char(0xE0 | (code >> 12)); out += char(0x80 | ((code >> 6) & 0x3F)); out += char(0x80 | (code & 0x3F)); }
    else { out += char(0xF0 | (code >> 18)); out += char(0x80 | ((code >> 12) & 0x3F)); out += char(0x80 | ((code >> 6) & 0x3F)); out += char(0x80 | (code & 0x3F)); }
  }
  static std::string readString(const std::string& t, size_t& at) {
    std::string out;
    at++;  // the opening quote
    while (at < t.size() && t[at] != '"') {
      char ch = t[at++];
      if (ch != '\\') { out += ch; continue; }
      if (at >= t.size()) break;
      char e = t[at++];
      switch (e) {
        case 'n': out += '\n'; break; case 't': out += '\t'; break; case 'r': out += '\r'; break;
        case 'b': out += '\b'; break; case 'f': out += '\f'; break;
        case 'u': {
          unsigned code = std::stoul(t.substr(at, 4), nullptr, 16); at += 4;
          if (code >= 0xD800 && code < 0xDC00 && t.compare(at, 2, "\\u") == 0) {
            unsigned low = std::stoul(t.substr(at + 2, 4), nullptr, 16); at += 6;
            code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
          }
          utf8(out, code);
          break;
        }
        default: out += e;
      }
    }
    if (at >= t.size()) throw std::runtime_error("Kinema: a JSON string does not end.");
    at++;  // the closing quote
    return out;
  }
  static Json read(const std::string& t, size_t& at) {
    skip(t, at);
    if (at >= t.size()) throw std::runtime_error("Kinema: the JSON ends too early.");
    char ch = t[at];
    if (ch == '{') {
      Json j = object();
      at++; skip(t, at);
      if (at < t.size() && t[at] == '}') { at++; return j; }
      for (;;) {
        skip(t, at);
        if (at >= t.size() || t[at] != '"') throw std::runtime_error("Kinema: a JSON object needs a name here.");
        std::string key = readString(t, at);
        skip(t, at);
        if (at >= t.size() || t[at] != ':') throw std::runtime_error("Kinema: a JSON object needs ':' after a name.");
        at++;
        j.members.emplace_back(std::move(key), read(t, at));
        skip(t, at);
        if (at < t.size() && t[at] == ',') { at++; continue; }
        if (at < t.size() && t[at] == '}') { at++; return j; }
        throw std::runtime_error("Kinema: a JSON object does not end.");
      }
    }
    if (ch == '[') {
      Json j = array();
      at++; skip(t, at);
      if (at < t.size() && t[at] == ']') { at++; return j; }
      for (;;) {
        j.items.push_back(read(t, at));
        skip(t, at);
        if (at < t.size() && t[at] == ',') { at++; continue; }
        if (at < t.size() && t[at] == ']') { at++; return j; }
        throw std::runtime_error("Kinema: a JSON list does not end.");
      }
    }
    if (ch == '"') return Json(readString(t, at));
    if (t.compare(at, 4, "true") == 0) { at += 4; return Json(true); }
    if (t.compare(at, 5, "false") == 0) { at += 5; return Json(false); }
    if (t.compare(at, 4, "null") == 0) { at += 4; return Json(); }
    size_t used = 0;
    double n;
    try { n = std::stod(t.substr(at, 40), &used); } catch (...) { throw std::runtime_error("Kinema: this is not JSON."); }
    at += used;
    return Json(n);
  }
  static void writeString(std::string& out, const std::string& s) {
    out += '"';
    for (unsigned char ch : s) {
      if (ch == '"' || ch == '\\') { out += '\\'; out += char(ch); }
      else if (ch == '\n') out += "\\n";
      else if (ch < 0x20) { char buf[8]; std::snprintf(buf, sizeof buf, "\\u%04x", ch); out += buf; }
      else out += char(ch);
    }
    out += '"';
  }
  void write(std::string& out) const {
    switch (type) {
      case Type::Null: out += "null"; break;
      case Type::Bool: out += boolean ? "true" : "false"; break;
      case Type::Number: {
        if (!std::isfinite(number)) { out += "null"; break; }
        char buf[32];
        std::snprintf(buf, sizeof buf, "%.17g", number);
        out += buf;
        break;
      }
      case Type::String: writeString(out, string); break;
      case Type::Array:
        out += '[';
        for (size_t i = 0; i < items.size(); i++) { if (i) out += ','; items[i].write(out); }
        out += ']';
        break;
      case Type::Object:
        out += '{';
        for (size_t i = 0; i < members.size(); i++) { if (i) out += ','; writeString(out, members[i].first); out += ':'; members[i].second.write(out); }
        out += '}';
        break;
    }
  }
};

// ---- what a sample holds ------------------------------------------------------------------------

using Vec3 = std::array<double, 3>;

struct Camera {
  Vec3 position{};   // meters, y up
  Vec3 target{};     // the point the camera looks at
  Vec3 up{0, 1, 0};  // what is up in the picture: +y, except during a loop
  double fov = 50;   // vertical field of view, degrees
};
struct ObjectState {
  std::optional<Vec3> position;  // empty when the script never placed the object: leave it where your world has it
  double rotation = 0;           // degrees turned about the vertical axis, counter-clockwise seen from above
  double scale = 100;            // percent of the size your world gave the object
  bool visible = true;
};
struct LightState { double level = 100; };  // percent of the light's own brightness
struct SoundState {
  double volume = 100;                 // percent
  bool playing = false;
  std::optional<double> startedAt;     // scene time at which it last started
};
struct Sample {
  int sceneIndex = 0;
  std::string scene;
  double sceneTime = 0;                // seconds since that scene began
  Camera camera;
  std::map<std::string, ObjectState> objects;
  std::map<std::string, LightState> lights;
  std::map<std::string, SoundState> sounds;
  std::optional<double> fade;          // while a fade runs: 0 to 1 as the scene before fades out
};
struct Event { std::string type, name, scene; double time = 0; };  // cues and gates, in file time
struct SceneSpan { std::string name; double start = 0, end = 0; };

using Points = std::map<std::string, Vec3>;

namespace detail {

constexpr double PI = 3.14159265358979323846;
constexpr double MIN_DISTANCE = 0.1, FOV_MIN = 10, FOV_MAX = 120;
constexpr double ORBIT_MAX_ELEVATION = 89.9;  // degrees: an orbit stops this close to straight above or below
constexpr Vec3 FORWARD{0, 0, -1};  // with nothing to look at, the camera faces -Z

inline Vec3 sub(const Vec3& a, const Vec3& b) { return {a[0] - b[0], a[1] - b[1], a[2] - b[2]}; }
inline Vec3 add(const Vec3& a, const Vec3& b) { return {a[0] + b[0], a[1] + b[1], a[2] + b[2]}; }
inline Vec3 scale(const Vec3& a, double s) { return {a[0] * s, a[1] * s, a[2] * s}; }
inline double dot(const Vec3& a, const Vec3& b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
inline Vec3 cross(const Vec3& a, const Vec3& b) { return {a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]}; }
inline double length(const Vec3& a) { return std::sqrt(dot(a, a)); }
inline Vec3 normalize(const Vec3& a) { double l = length(a); return l < 1e-9 ? Vec3{0, 0, 0} : scale(a, 1 / l); }
inline double lerp(double a, double b, double u) { return a + (b - a) * u; }
inline Vec3 lerp3(const Vec3& a, const Vec3& b, double u) { return {lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)}; }

/** Turns v about the vertical axis: counter-clockwise seen from above. */
inline Vec3 rotateY(const Vec3& v, double degrees) {
  double r = degrees * PI / 180, c = std::cos(r), s = std::sin(r);
  return {v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c};
}
/** Around the vertical axis through center, and over the top; the distance to center never changes. */
inline Vec3 orbit(const Json& move, const Vec3& position, const Vec3& center, double u) {
  double angle = move.has("angle") ? move.num("angle") : move.num("rate") * move.num("duration");
  std::string direction = move.has("direction") ? move.str("direction") : "right";
  double turn = angle, climb = move.num("climb", 0);
  if (direction == "up") { turn = 0; climb = angle; }
  else if (direction == "down") { turn = 0; climb = -angle; }
  else if (direction == "left") turn = -angle;
  Vec3 v = sub(position, center);
  if (climb == 0) return add(center, rotateY(v, turn * u));
  double start = std::atan2(v[1], std::hypot(v[0], v[2])) * 180 / PI;
  double end = std::max(-ORBIT_MAX_ELEVATION, std::min(ORBIT_MAX_ELEVATION, start + climb));
  double elevation = lerp(start, end, u) * PI / 180, heading = std::atan2(v[0], v[2]) + turn * u * PI / 180;
  double r = length(v), level = r * std::cos(elevation);
  return add(center, {level * std::sin(heading), r * std::sin(elevation), level * std::cos(heading)});
}
/** Turns v about the unit vector axis. */
inline Vec3 rotateAbout(const Vec3& v, const Vec3& axis, double degrees) {
  double r = degrees * PI / 180, c = std::cos(r), s = std::sin(r);
  return add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1 - c)));
}
/** What is up in the picture of an upright camera. Straight down that is -z, straight up +z. */
inline Vec3 uprightUp(const Vec3& position, const Vec3& lookAt) {
  Vec3 back = normalize(sub(position, lookAt));
  if (length(back) < 1e-9) return {0, 1, 0};
  Vec3 across = normalize(cross({0, 1, 0}, back));
  return normalize(cross(back, length(across) < 1e-9 ? Vec3{1, 0, 0} : across));
}
inline Vec3 tilt(const Vec3& position, const Vec3& lookAt, double degrees) {
  double distance = length(sub(lookAt, position));
  Vec3 direction = normalize(sub(lookAt, position));
  if (length(direction) < 1e-9) return lookAt;
  Vec3 right = normalize(cross(direction, {0, 1, 0}));
  double r = degrees * PI / 180, c = std::cos(r), s = std::sin(r);
  Vec3 turned = add(add(scale(direction, c), scale(cross(right, direction), s)), scale(right, dot(right, direction) * (1 - c)));
  return add(position, scale(normalize(turned), distance));
}
inline Vec3 rightOf(const Vec3& position, const std::optional<Vec3>& lookAt) {
  Vec3 forward = lookAt ? sub(*lookAt, position) : FORWARD;
  Vec3 right = normalize(cross(forward, {0, 1, 0}));
  return length(right) < 1e-9 ? Vec3{1, 0, 0} : right;
}
inline Vec3 shakeOffset(double amplitude, double seconds, double duration) {
  if (seconds <= 0 || seconds >= duration) return {0, 0, 0};
  double envelope = std::sin(PI * seconds / duration);
  auto wave = [&](double hz, double phase) { return amplitude * envelope * std::sin(2 * PI * hz * seconds + phase); };
  return {wave(7, 0), wave(9, 1), wave(5, 2)};
}
inline double ease(const std::string& name, double t) {
  if (name == "smoothstep") return t * t * (3 - 2 * t);
  if (name == "ease-in") return t * t * t;
  if (name == "ease-out") return 1 - std::pow(1 - t, 3);
  if (name == "snap") return t > 0 ? 1 : 0;
  return t;  // linear
}

struct Pose { Vec3 position{}; std::optional<Vec3> lookAt; double fov = 50; Vec3 up{0, 1, 0}; };

/** The camera `u` of the way (0 to 1, already eased) through `move`, starting from `from`. */
inline Pose advance(const Json& move, const Pose& from, const Points& points, double u) {
  const std::string& kind = move.str("type");
  double amount = move.num("rate", 0) * move.num("duration") * u;
  Pose out = from;
  if (kind == "cut") {
    if (u <= 0) return from;
    out.position = points.at(move.str("target"));
    if (move.has("lookAt") && move.at("lookAt").type == Json::Type::String) out.lookAt = points.at(move.str("lookAt"));
  } else if (kind == "orbit") {
    out.position = orbit(move, from.position, points.at(move.str("around")), u);
  } else if (kind == "loop") {
    if (!from.lookAt || u <= 0 || u >= 1) return from;  // it ends exactly where it began
    // The whole camera turns around the anchor as one piece, along the circle that passes straight above it.
    const Vec3& center = points.at(move.str("around"));
    Vec3 v = sub(from.position, center);
    double heading = std::atan2(v[0], v[2]), angle = (move.str("direction") == "up" ? 360 : -360) * u;
    Vec3 axis{-std::cos(heading), 0, std::sin(heading)};
    out.position = add(center, rotateAbout(v, axis, angle));
    out.lookAt = add(center, rotateAbout(sub(*from.lookAt, center), axis, angle));
    out.up = rotateAbout(uprightUp(from.position, *from.lookAt), axis, angle);
  } else if (kind == "push_in" || kind == "pull_out") {
    if (!from.lookAt) return from;
    double d = length(sub(from.position, *from.lookAt));
    if (d < 1e-9) return from;
    double fraction = move.num("rate") * move.num("duration");
    double start = std::max(d, MIN_DISTANCE);
    double end = std::max(kind == "push_in" ? start * (1 - fraction) : start * (1 + fraction), MIN_DISTANCE);
    out.position = add(*from.lookAt, scale(normalize(sub(from.position, *from.lookAt)), start + (end - start) * u));
  } else if (kind == "pan") {
    if (!from.lookAt) return from;
    out.lookAt = add(from.position, rotateY(sub(*from.lookAt, from.position), move.str("direction") == "left" ? amount : -amount));
  } else if (kind == "tilt") {
    if (!from.lookAt) return from;
    out.lookAt = tilt(from.position, *from.lookAt, move.str("direction") == "up" ? amount : -amount);
  } else if (kind == "zoom") {
    double change = move.num("rate") * move.num("duration") * (move.str("direction") == "in" ? -1 : 1);
    double end = std::max(FOV_MIN, std::min(FOV_MAX, from.fov + change));
    out.fov = from.fov + (end - from.fov) * u;
  } else if (kind == "fly_to" || kind == "rise_to" || kind == "descend_to") {
    out.position = lerp3(from.position, points.at(move.str("target")), u);
    // The point it looks at travels in a straight line too.
    if (move.has("lookAt")) out.lookAt = lerp3(from.lookAt ? *from.lookAt : add(from.position, FORWARD), points.at(move.str("lookAt")), u);
  } else if (kind == "fall_to") {
    // From rest under gravity: distance grows with the square of time.
    out.position = lerp3(from.position, points.at(move.str("target")), u * u);
  } else if (kind == "slide") {
    Vec3 offset = scale(rightOf(from.position, from.lookAt), move.str("direction") == "right" ? amount : -amount);
    out.position = add(from.position, offset);
    if (from.lookAt) out.lookAt = add(*from.lookAt, offset);
  }
  return out;  // hold and shake leave the pose as it is
}

/** Actions in start order on one channel, each continuing from the state the one before left. */
template <class State>
std::function<State(double)> lane(std::vector<const Json*> actions, State initial, std::function<State(const Json&, const State&, double)> step) {
  std::vector<State> starts{initial};
  for (const Json* a : actions) starts.push_back(step(*a, starts.back(), 1.0));
  return [actions, starts, step](double t) -> State {
    size_t i = 0;
    // Every action that has ended by t counts in full, so an instant at time T is in effect at T.
    while (i < actions.size() && t >= actions[i]->num("end")) i++;
    if (i == actions.size()) return starts[i];
    const Json& a = *actions[i];
    if (t <= a.num("start")) return starts[i];
    return step(a, starts[i], ease(a.str("ease", "linear"), (t - a.num("start")) / a.num("duration")));
  };
}

inline std::vector<const Json*> ofType(const Json& actions, std::initializer_list<const char*> kinds, bool keep = true) {
  std::vector<const Json*> out;
  for (const Json& a : actions.items) {
    bool match = false;
    for (const char* k : kinds) if (a.str("type") == k) match = true;
    if (match == keep) out.push_back(&a);
  }
  return out;
}

inline Vec3 point(const Json& value, const std::string& name) {
  Vec3 p{};
  bool ok = value.type == Json::Type::Array && value.items.size() >= 3;
  for (int i = 0; ok && i < 3; i++) { ok = value.items[i].type == Json::Type::Number && std::isfinite(value.items[i].number); p[i] = value.items[i].number; }
  if (!ok) throw std::runtime_error("Kinema: anchor \"" + name + "\" is not a finite [x, y, z] point.");
  return p;
}

struct ObjectLanes {
  std::function<std::optional<Vec3>(double)> position;
  std::function<double(double)> rotation, scale;
  std::function<bool(double)> visible;
};
struct SoundLanes { std::function<double(double)> volume; std::function<std::optional<double>(double)> startedAt; };

struct SceneSampler {
  Points points;
  std::function<Pose(double)> pose, lens;
  std::vector<const Json*> shakes;
  std::vector<std::pair<std::string, ObjectLanes>> objects;
  std::vector<std::pair<std::string, std::function<double(double)>>> lights;
  std::vector<std::pair<std::string, SoundLanes>> sounds;

  SceneSampler(const Json& scene, const Points& anchors, const Points& objectPositions) {
    for (const auto& a : scene.at("anchors").members) points[a.first] = point(a.second, a.first);
    for (const auto& a : anchors) if (points.count(a.first)) points[a.first] = a.second;
    auto need = [&](const Json& holder, const char* key) {
      const Json* name = holder.find(key);
      if (name && name->type == Json::Type::String && !points.count(name->string))
        throw std::runtime_error("Kinema: scene \"" + scene.str("name") + "\" references unknown anchor \"" + name->string + "\".");
    };
    const Json& camera = scene.at("camera");
    const Json& start = camera.at("start");
    need(start, "position"); need(start, "lookAt");
    for (const Json& m : camera.at("moves").items) { need(m, "around"); need(m, "target"); need(m, "lookAt"); }

    Pose initial;
    initial.position = points.at(start.str("position"));
    if (start.has("lookAt") && start.at("lookAt").type == Json::Type::String) initial.lookAt = points.at(start.str("lookAt"));
    initial.fov = camera.num("fov");
    const Points* pts = &points;  // the lanes outlive this constructor; SceneSampler is never copied after it is made
    std::function<Pose(const Json&, const Pose&, double)> step = [pts](const Json& m, const Pose& from, double u) { return advance(m, from, *pts, u); };
    // Where the camera is and what it looks at is one channel; the lens is another; shakes ride on top.
    pose = lane<Pose>(ofType(camera.at("moves"), {"zoom", "hold", "shake"}, false), initial, step);
    lens = lane<Pose>(ofType(camera.at("moves"), {"zoom"}), initial, step);
    shakes = ofType(camera.at("moves"), {"shake"});

    if (const Json* list = scene.find("objects")) for (const auto& entry : list->members) {
      const std::string& name = entry.first;
      const Json& o = entry.second;
      need(o, "at");
      for (const Json& a : o.at("actions").items) if (a.str("type") == "move_to" || a.str("type") == "drop_to") need(a, "target");
      std::optional<Vec3> home;
      if (o.has("at") && o.at("at").type == Json::Type::String) home = points.at(o.str("at"));
      else if (objectPositions.count(name)) home = objectPositions.at(name);
      ObjectLanes lanes;
      lanes.position = lane<std::optional<Vec3>>(ofType(o.at("actions"), {"move_to", "drop_to", "bounce"}), home,
        [pts](const Json& a, const std::optional<Vec3>& at, double u) -> std::optional<Vec3> {
          if (a.str("type") == "bounce") {
            if (!at || u >= 1) return at;
            return Vec3{(*at)[0], (*at)[1] + a.num("height") * (1 - u) * std::fabs(std::sin(PI * a.num("hops") * u)), (*at)[2]};
          }
          const Vec3& target = pts->at(a.str("target"));
          // With no known start an object cannot travel: it is at its target when the move ends.
          if (!at) return u >= 1 ? std::optional<Vec3>(target) : std::nullopt;
          return lerp3(*at, target, a.str("type") == "drop_to" ? u * u : u);  // a drop starts from rest
        });
      lanes.rotation = lane<double>(ofType(o.at("actions"), {"spin", "wobble"}), 0.0, [](const Json& a, const double& degrees, double u) {
        if (a.str("type") == "wobble") return degrees + (u < 1 ? a.num("angle") * (1 - u) * std::sin(2 * PI * a.num("swings") * u) : 0.0);
        return degrees + a.num("rate") * a.num("duration") * u;
      });
      lanes.scale = lane<double>(ofType(o.at("actions"), {"scale"}), 100.0, [](const Json& a, const double&, double u) { return lerp(a.num("from"), a.num("to"), u); });
      lanes.visible = lane<bool>(ofType(o.at("actions"), {"show", "hide"}), o.at("visible").boolean,
        [](const Json& a, const bool& was, double u) { return u >= 1 ? a.str("type") == "show" : was; });
      objects.emplace_back(name, std::move(lanes));
    }
    if (const Json* list = scene.find("lights")) for (const auto& entry : list->members)
      lights.emplace_back(entry.first, lane<double>(ofType(entry.second.at("actions"), {}, false), entry.second.num("level"),
        [](const Json& a, const double&, double u) { return lerp(a.num("from"), a.num("to"), u); }));
    if (const Json* list = scene.find("sounds")) for (const auto& entry : list->members) {
      SoundLanes lanes;
      lanes.volume = lane<double>(ofType(entry.second.at("actions"), {"volume"}), entry.second.num("volume"),
        [](const Json& a, const double&, double u) { return lerp(a.num("from"), a.num("to"), u); });
      lanes.startedAt = lane<std::optional<double>>(ofType(entry.second.at("actions"), {"play", "stop"}), std::nullopt,
        [](const Json& a, const std::optional<double>& was, double u) -> std::optional<double> {
          if (u < 1) return was;
          return a.str("type") == "play" ? std::optional<double>(a.num("start")) : std::nullopt;
        });
      sounds.emplace_back(entry.first, std::move(lanes));
    }
  }
  SceneSampler(const SceneSampler&) = delete;
  SceneSampler& operator=(const SceneSampler&) = delete;

  void fill(Sample& out, double t) const {
    Pose p = pose(t);
    Vec3 jolt{0, 0, 0};
    for (const Json* m : shakes) if (t > m->num("start") && t < m->num("end")) { jolt = shakeOffset(m->num("amplitude"), t - m->num("start"), m->num("duration")); break; }
    out.camera.position = add(p.position, jolt);
    out.camera.target = p.lookAt ? *p.lookAt : add(p.position, FORWARD);
    out.camera.up = p.up;
    out.camera.fov = lens(t).fov;
    for (const auto& o : objects) out.objects[o.first] = ObjectState{o.second.position(t), o.second.rotation(t), o.second.scale(t), o.second.visible(t)};
    for (const auto& l : lights) out.lights[l.first] = LightState{l.second(t)};
    for (const auto& s : sounds) { auto since = s.second.startedAt(t); out.sounds[s.first] = SoundState{s.second.volume(t), since.has_value(), since}; }
  }
};

inline double r6(double n) { return std::round(n * 1e6) / 1e6; }
inline Json list3(const Vec3& v) { Json j = Json::array(); for (double n : v) j.push(r6(n)); return j; }

}  // namespace detail

// ---- the player -----------------------------------------------------------------------------------

/**
 * A compiled Kinema script, ready to be asked for its state at any time.
 * `anchors` moves named places; timing stays as compiled. `objectPositions` says where your world
 * has the objects that the script does not place.
 */
class Sampler {
 public:
  explicit Sampler(Json ir, const Points& anchors = {}, const Points& objectPositions = {}) : ir_(std::make_shared<Json>(checked(std::move(ir)))) {
    duration_ = ir_->num("duration");
    for (const Json& s : ir_->at("scenes").items) {
      samplers_.push_back(std::make_shared<detail::SceneSampler>(s, anchors, objectPositions));
      scenes_.push_back({s.str("name"), s.num("start"), s.num("end")});
      if (const Json* events = s.find("events")) for (const Json& e : events->items)
        events_.push_back({e.str("type"), e.str("name"), s.str("name"), s.num("start") + e.num("time")});
    }
  }
  static Sampler fromText(const std::string& json, const Points& anchors = {}, const Points& objectPositions = {}) {
    return Sampler(Json::parse(json), anchors, objectPositions);
  }
  /** Reads a compiled script from a file (`kinema compile file.kinema -o file.ir.json`). */
  static Sampler fromFile(const std::string& path, const Points& anchors = {}, const Points& objectPositions = {}) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("Kinema: cannot open " + path);
    std::stringstream text;
    text << in.rdbuf();
    return fromText(text.str(), anchors, objectPositions);
  }

  double duration() const { return duration_; }
  const std::vector<SceneSpan>& scenes() const { return scenes_; }
  /** Cues and gates in file time, in the order the script has them. */
  const std::vector<Event>& events() const { return events_; }

  /** The state at a time in the whole file. Times before the start or after the end are held. */
  Sample sampleAt(double seconds) const {
    double t = std::isfinite(seconds) ? std::min(std::max(seconds, 0.0), duration_) : 0.0;
    size_t i = 0;
    // A scene owns its start but not its end; the last scene also owns the final instant.
    while (i + 1 < scenes_.size() && t >= scenes_[i].end) i++;
    return sampleScene(int(i), t - scenes_[i].start);
  }
  Sample sampleFrame(double frame, double fps) const { return sampleAt(frame / fps); }

  /** The state of one scene at a time counted from that scene's own start. */
  Sample sampleScene(int index, double seconds) const {
    const Json& scene = ir_->at("scenes").items.at(size_t(index));
    double length = scene.num("duration");
    Sample out;
    out.sceneIndex = index;
    out.scene = scene.str("name");
    out.sceneTime = std::isfinite(seconds) ? std::min(std::max(seconds, 0.0), length) : 0.0;
    samplers_[size_t(index)]->fill(out, out.sceneTime);
    const Json& transition = scene.at("transition");
    if (transition.str("type") == "fade" && out.sceneTime < transition.num("duration")) out.fade = out.sceneTime / transition.num("duration");
    return out;
  }

  /** The whole script as rows at a fixed frame rate: the baked-tracks form (spec/ADAPTERS.md). */
  Json bake(double fps = 30) const {
    if (!(fps > 0 && fps <= 1000)) throw std::runtime_error("Kinema: fps must be a number from just above 0 to 1000.");
    using detail::r6;
    // Each part is built on its own and then put in place: a Json does not keep references to its members stable.
    Json scenes = Json::array();
    const auto& all = ir_->at("scenes").items;
    for (size_t index = 0; index < all.size(); index++) {
      const Json& scene = all[index];
      double start = scene.num("start"), end = scene.num("end"), length = scene.num("duration");
      // The frame grid belongs to the file; each scene also gets its own first and last instant.
      std::vector<double> times{0};
      for (long k = long(std::floor(start * fps + 1e-9)) + 1; k / fps < end - 1e-9; k++) {
        double local = r6(k / fps - start);
        if (local > 1e-9) times.push_back(local);
      }
      if (length > 1e-9) times.push_back(length);
      std::vector<Sample> rows;
      for (double t : times) rows.push_back(sampleScene(int(index), t));
      auto track = [&rows](const std::function<Json(const Sample&)>& read) { Json list = Json::array(); for (const Sample& x : rows) list.push(read(x)); return list; };

      Json camera = Json::object();
      camera.set("position", track([](const Sample& x) { return detail::list3(x.camera.position); }));
      camera.set("target", track([](const Sample& x) { return detail::list3(x.camera.target); }));
      bool loops = false;
      for (const Json& m : scene.at("camera").at("moves").items) loops = loops || m.str("type") == "loop";
      if (loops) camera.set("up", track([](const Sample& x) { return detail::list3(x.camera.up); }));
      camera.set("fov", track([](const Sample& x) { return Json(r6(x.camera.fov)); }));
      Json objects = Json::object();
      if (const Json* list = scene.find("objects")) for (const auto& entry : list->members) {
        const std::string& name = entry.first;
        Json o = Json::object();
        o.set("position", track([&name](const Sample& x) { const auto& at = x.objects.at(name).position; return at ? detail::list3(*at) : Json(); }));
        o.set("rotation", track([&name](const Sample& x) { return Json(r6(x.objects.at(name).rotation)); }));
        o.set("scale", track([&name](const Sample& x) { return Json(r6(x.objects.at(name).scale)); }));
        o.set("visible", track([&name](const Sample& x) { return Json(x.objects.at(name).visible); }));
        objects.set(name, std::move(o));
      }
      Json lights = Json::object();
      if (const Json* list = scene.find("lights")) for (const auto& entry : list->members) {
        const std::string& name = entry.first;
        Json l = Json::object();
        l.set("level", track([&name](const Sample& x) { return Json(r6(x.lights.at(name).level)); }));
        lights.set(name, std::move(l));
      }
      Json sounds = Json::object();
      if (const Json* list = scene.find("sounds")) for (const auto& entry : list->members) {
        const std::string& name = entry.first;
        // Each play runs until the next play or stop of the same sound, or to the end of the scene (null).
        std::vector<std::pair<double, std::optional<double>>> runs;
        for (const Json& a : entry.second.at("actions").items) {
          const std::string& kind = a.str("type");
          if ((kind == "play" || kind == "stop") && !runs.empty() && !runs.back().second) runs.back().second = a.num("start");
          if (kind == "play") runs.emplace_back(a.num("start"), std::nullopt);
        }
        Json plays = Json::array();
        for (const auto& run : runs) { Json play = Json::object(); play.set("start", run.first); play.set("end", run.second ? Json(*run.second) : Json()); plays.push(std::move(play)); }
        Json sound = Json::object();
        sound.set("volume", track([&name](const Sample& x) { return Json(r6(x.sounds.at(name).volume)); }));
        sound.set("plays", std::move(plays));
        sounds.set(name, std::move(sound));
      }
      Json list = Json::array();
      for (double t : times) list.push(t);
      Json s = Json::object();
      s.set("name", scene.str("name")); s.set("start", start); s.set("end", end); s.set("transition", scene.at("transition"));
      s.set("times", std::move(list)); s.set("camera", std::move(camera)); s.set("objects", std::move(objects)); s.set("lights", std::move(lights)); s.set("sounds", std::move(sounds));
      scenes.push(std::move(s));
    }
    Json events = Json::array();
    for (const Event& e : events_) { Json j = Json::object(); j.set("type", e.type); j.set("name", e.name); j.set("scene", e.scene); j.set("time", r6(e.time)); events.push(std::move(j)); }
    Json units = Json::object();
    units.set("length", "m"); units.set("angle", "deg"); units.set("up", "+y"); units.set("handedness", "right"); units.set("level", "%");
    Json out = Json::object();
    out.set("format", "kinema-baked"); out.set("version", "1.0.0"); out.set("units", std::move(units));
    out.set("fps", fps); out.set("duration", duration_); out.set("scenes", std::move(scenes)); out.set("events", std::move(events));
    return out;
  }

 private:
  static Json checked(Json ir) {
    if (ir.type != Json::Type::Object || ir.str("language", "") != "kinema" || !ir.has("scenes"))
      throw std::runtime_error("Kinema: this is not compiled Kinema (run: kinema compile file.kinema).");
    return ir;
  }

  // Shared, so a Sampler can be copied cheaply and the lanes' pointers into the IR stay valid.
  std::shared_ptr<Json> ir_;
  std::vector<std::shared_ptr<detail::SceneSampler>> samplers_;
  std::vector<SceneSpan> scenes_;
  std::vector<Event> events_;
  double duration_ = 0;
};

}  // namespace kinema

#endif  // KINEMA_HPP
