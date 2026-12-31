// kinema_bake: writes a compiled script as baked tracks, or prints the state at one moment.
//
//   c++ -std=c++17 -O2 kinema_bake.cpp -o kinema_bake
//   ./kinema_bake bake shot.ir.json --fps 30 -o shot.baked.json
//   ./kinema_bake sample shot.ir.json 1.5
//
// --anchor NAME X Y Z moves a named place. --place OBJECT X Y Z says where your world has an object
// the script does not place.

#include <cstdlib>
#include <cstring>
#include <iostream>

#include "kinema.hpp"

int main(int argc, char** argv) {
  const std::string mode = argc > 1 ? argv[1] : "";
  if (argc < 3 || (mode != "bake" && mode != "sample") || (mode == "sample" && argc < 4)) {
    std::cerr << "Usage: kinema_bake bake <file.ir.json> [--fps N] [-o out.json] [--anchor NAME X Y Z] [--place OBJECT X Y Z]\n"
                 "       kinema_bake sample <file.ir.json> <seconds>\n";
    return 2;
  }
  try {
    kinema::Points anchors, places;
    for (int i = 3; i + 4 < argc; i++) {
      const bool anchor = !std::strcmp(argv[i], "--anchor");
      if (anchor || !std::strcmp(argv[i], "--place")) (anchor ? anchors : places)[argv[i + 1]] = {std::atof(argv[i + 2]), std::atof(argv[i + 3]), std::atof(argv[i + 4])};
    }
    kinema::Sampler movie = kinema::Sampler::fromFile(argv[2], anchors, places);
    if (mode == "sample") {
      kinema::Sample s = movie.sampleAt(std::atof(argv[3]));
      std::printf("scene %s at %.6f s\ncamera position %.6f %.6f %.6f\ncamera target   %.6f %.6f %.6f\nfov %.6f\n", s.scene.c_str(), s.sceneTime,
                  s.camera.position[0], s.camera.position[1], s.camera.position[2], s.camera.target[0], s.camera.target[1], s.camera.target[2], s.camera.fov);
      for (const auto& o : s.objects) {
        if (o.second.position) std::printf("object %s at %.6f %.6f %.6f", o.first.c_str(), (*o.second.position)[0], (*o.second.position)[1], (*o.second.position)[2]);
        else std::printf("object %s where the world has it", o.first.c_str());
        std::printf(", turned %.6f, size %.6f%%, %s\n", o.second.rotation, o.second.scale, o.second.visible ? "visible" : "hidden");
      }
      for (const auto& l : s.lights) std::printf("light %s at %.6f%%\n", l.first.c_str(), l.second.level);
      for (const auto& x : s.sounds) std::printf("sound %s at %.6f%%, %s\n", x.first.c_str(), x.second.volume, x.second.playing ? "playing" : "silent");
      return 0;
    }
    double fps = 30;
    const char* out = nullptr;
    for (int i = 3; i + 1 < argc; i++) {
      if (!std::strcmp(argv[i], "--fps")) fps = std::atof(argv[i + 1]);
      if (!std::strcmp(argv[i], "-o")) out = argv[i + 1];
    }
    const std::string text = movie.bake(fps).dump();
    if (out) { std::ofstream file(out, std::ios::binary); file << text << "\n"; }
    else std::cout << text << "\n";
    return 0;
  } catch (const std::exception& e) {
    std::cerr << e.what() << "\n";
    return 1;
  }
}
