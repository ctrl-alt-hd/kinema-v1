// Kinema for Unreal Engine: skeleton. NOT COMPILED OR RUN. See README.md in this folder.

#include "KinemaBakedPlayerComponent.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/AudioComponent.h"
#include "Components/LightComponent.h"
#include "EngineUtils.h"
#include "Misc/FileHelper.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
    FVector Point(const TArray<TSharedPtr<FJsonValue>>& P)
    {
        return UKinemaBakedPlayerComponent::ToUnreal(P[0]->AsNumber(), P[1]->AsNumber(), P[2]->AsNumber());
    }
}

UKinemaBakedPlayerComponent::UKinemaBakedPlayerComponent()
{
    PrimaryComponentTick.bCanEverTick = true;
}

AActor* UKinemaBakedPlayerComponent::FindByName(const FString& Name) const
{
    for (TActorIterator<AActor> It(GetWorld()); It; ++It)
    {
        if (It->GetActorNameOrLabel() == Name) return *It;
    }
    return nullptr;
}

void UKinemaBakedPlayerComponent::BeginPlay()
{
    Super::BeginPlay();

    FString Text;
    if (!FFileHelper::LoadFileToString(Text, *BakedFile.FilePath)) return;
    const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Text);
    if (!FJsonSerializer::Deserialize(Reader, Data) || !Data.IsValid() || Data->GetStringField(TEXT("format")) != TEXT("kinema-baked"))
    {
        Data.Reset();
        return;
    }
    Duration = Data->GetNumberField(TEXT("duration"));

    // Bind every declared name once, and remember how each subject was found.
    for (const TSharedPtr<FJsonValue>& SceneValue : Data->GetArrayField(TEXT("scenes")))
    {
        const TSharedPtr<FJsonObject> Scene = SceneValue->AsObject();
        for (const auto& Pair : Scene->GetObjectField(TEXT("objects"))->Values)
        {
            if (Objects.Contains(Pair.Key)) continue;
            if (AActor* Actor = FindByName(Pair.Key))
            {
                Objects.Add(Pair.Key, Actor);
                ObjectBase.Add(Pair.Key, { Actor->GetActorLocation(), Actor->GetActorRotation(), Actor->IsHidden(), Actor->GetActorScale3D() });
            }
            else Unbound.AddUnique(TEXT("object ") + Pair.Key);
        }
        for (const auto& Pair : Scene->GetObjectField(TEXT("lights"))->Values)
        {
            if (Lights.Contains(Pair.Key)) continue;
            AActor* Actor = FindByName(Pair.Key);
            if (ULightComponent* Light = Actor ? Actor->FindComponentByClass<ULightComponent>() : nullptr)
            {
                Lights.Add(Pair.Key, Light);
                LightBase.Add(Pair.Key, Light->Intensity);
            }
            else Unbound.AddUnique(TEXT("light ") + Pair.Key);
        }
        for (const auto& Pair : Scene->GetObjectField(TEXT("sounds"))->Values)
        {
            if (Sounds.Contains(Pair.Key)) continue;
            AActor* Actor = FindByName(Pair.Key);
            if (UAudioComponent* Audio = Actor ? Actor->FindComponentByClass<UAudioComponent>() : nullptr) Sounds.Add(Pair.Key, Audio);
            else Unbound.AddUnique(TEXT("sound ") + Pair.Key);
        }
    }
    Apply();
    if (bPlayOnBeginPlay) Play();
}

void UKinemaBakedPlayerComponent::Play()
{
    if (Time >= Duration) { Time = 0.f; Passed.Reset(); }
    bPlaying = true;
}

void UKinemaBakedPlayerComponent::Pause()
{
    bPlaying = false;
    WaitingFor = NAME_None;
}

void UKinemaBakedPlayerComponent::Seek(float Seconds)
{
    if (!Data.IsValid()) return;
    Time = FMath::Clamp(Seconds, 0.f, Duration);
    // Cues and gates at or after the new time act again.
    const TArray<TSharedPtr<FJsonValue>>& Events = Data->GetArrayField(TEXT("events"));
    for (auto It = Passed.CreateIterator(); It; ++It)
    {
        if (Events[*It]->AsObject()->GetNumberField(TEXT("time")) >= Time) It.RemoveCurrent();
    }
    WaitingFor = NAME_None;
    Apply();
}

bool UKinemaBakedPlayerComponent::Signal(FName Event)
{
    if (WaitingFor.IsNone() || WaitingFor != Event) return false;
    WaitingFor = NAME_None;
    return true;
}

void UKinemaBakedPlayerComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
    Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
    if (!Data.IsValid() || !bPlaying || !WaitingFor.IsNone()) return;
    const float Next = Time + DeltaTime;

    // Events are in source order. Stop at the first gate on the way; report the cues before it.
    const TArray<TSharedPtr<FJsonValue>>& Events = Data->GetArrayField(TEXT("events"));
    for (int32 i = 0; i < Events.Num(); ++i)
    {
        const TSharedPtr<FJsonObject> Event = Events[i]->AsObject();
        const float At = Event->GetNumberField(TEXT("time"));
        if (Passed.Contains(i) || At < Time || At > FMath::Min(Next, Duration)) continue;
        Passed.Add(i);
        const FName Name(*Event->GetStringField(TEXT("name")));
        if (Event->GetStringField(TEXT("type")) == TEXT("cue")) { OnCue.Broadcast(Name); continue; }
        Time = At;
        WaitingFor = Name;
        Apply();
        OnWait.Broadcast(Name);
        return;
    }

    Time = Next;
    if (Time >= Duration)
    {
        if (bLoop && Duration > 0.f) { Time = FMath::Fmod(Time, Duration); Passed.Reset(); }
        else { Time = Duration; bPlaying = false; Apply(); OnEnded.Broadcast(); return; }
    }
    Apply();
}

void UKinemaBakedPlayerComponent::Apply()
{
    if (!Data.IsValid()) return;

    // A scene owns [start, end); the last scene also owns the final instant.
    const TArray<TSharedPtr<FJsonValue>>& Scenes = Data->GetArrayField(TEXT("scenes"));
    int32 S = 0;
    while (S < Scenes.Num() - 1 && Time >= Scenes[S]->AsObject()->GetNumberField(TEXT("end"))) ++S;
    const TSharedPtr<FJsonObject> Scene = Scenes[S]->AsObject();
    const float Local = Time - Scene->GetNumberField(TEXT("start"));
    const TArray<TSharedPtr<FJsonValue>>& Times = Scene->GetArrayField(TEXT("times"));
    int32 K = 0;
    while (K < Times.Num() - 2 && Times[K + 1]->AsNumber() <= Local) ++K;
    const int32 K1 = FMath::Min(K + 1, Times.Num() - 1);
    const float Span = Times[K1]->AsNumber() - Times[K]->AsNumber();
    const float U = Span > 0.f ? FMath::Clamp((Local - Times[K]->AsNumber()) / Span, 0.0, 1.0) : 0.f;

    if (Camera)
    {
        const TSharedPtr<FJsonObject> Cam = Scene->GetObjectField(TEXT("camera"));
        const auto& Positions = Cam->GetArrayField(TEXT("position"));
        const auto& Targets = Cam->GetArrayField(TEXT("target"));
        const auto& Fovs = Cam->GetArrayField(TEXT("fov"));
        const FVector Position = FMath::Lerp(Point(Positions[K]->AsArray()), Point(Positions[K1]->AsArray()), U);
        const FVector Target = FMath::Lerp(Point(Targets[K]->AsArray()), Point(Targets[K1]->AsArray()), U);
        Camera->SetActorLocation(Position);
        FVector Up = FVector::UpVector;
        // Only a scene with a loop says what is up in the picture.
        const TArray<TSharedPtr<FJsonValue>>* Ups = nullptr;
        if (Cam->TryGetArrayField(TEXT("up"), Ups)) Up = FMath::Lerp(Point((*Ups)[K]->AsArray()), Point((*Ups)[K1]->AsArray()), U);
        if (!(Target - Position).IsNearlyZero()) Camera->SetActorRotation(Ups ? FRotationMatrix::MakeFromXZ(Target - Position, Up).Rotator() : (Target - Position).Rotation());
        // Vertical field of view (Kinema) to horizontal (Unreal).
        UCameraComponent* Component = Camera->GetCameraComponent();
        const float Vertical = FMath::DegreesToRadians(FMath::Lerp(Fovs[K]->AsNumber(), Fovs[K1]->AsNumber(), U));
        Component->SetFieldOfView(FMath::RadiansToDegrees(2.f * FMath::Atan(FMath::Tan(Vertical / 2.f) * Component->AspectRatio)));
    }

    const TSharedPtr<FJsonObject> ObjectTracks = Scene->GetObjectField(TEXT("objects"));
    for (const auto& Pair : Objects)
    {
        AActor* Actor = Pair.Value.Get();
        if (!Actor) continue;
        const FBase& Base = ObjectBase[Pair.Key];
        // A subject this scene does not declare goes back to how it was found.
        if (!ObjectTracks->HasField(Pair.Key))
        {
            Actor->SetActorLocation(Base.Location);
            Actor->SetActorRotation(Base.Rotation);
            Actor->SetActorScale3D(Base.Scale);
            Actor->SetActorHiddenInGame(Base.bHidden);
            continue;
        }
        const TSharedPtr<FJsonObject> Track = ObjectTracks->GetObjectField(Pair.Key);
        const auto& Positions = Track->GetArrayField(TEXT("position"));
        if (!Positions[K]->IsNull() && !Positions[K1]->IsNull()) Actor->SetActorLocation(FMath::Lerp(Point(Positions[K]->AsArray()), Point(Positions[K1]->AsArray()), U));
        else if (!Positions[K]->IsNull()) Actor->SetActorLocation(Point(Positions[K]->AsArray()));
        else Actor->SetActorLocation(Base.Location);
        // Counter-clockwise seen from above in Kinema is negative yaw in Unreal.
        const auto& Turns = Track->GetArrayField(TEXT("rotation"));
        FRotator Rotation = Base.Rotation;
        Rotation.Yaw -= FMath::Lerp(Turns[K]->AsNumber(), Turns[K1]->AsNumber(), U);
        Actor->SetActorRotation(Rotation);
        // Size is a percentage of the size the actor was found with.
        const auto& Sizes = Track->GetArrayField(TEXT("scale"));
        Actor->SetActorScale3D(Base.Scale * (FMath::Lerp(Sizes[K]->AsNumber(), Sizes[K1]->AsNumber(), U) / 100.0));
        // Visibility is a step: the row at or before now decides.
        Actor->SetActorHiddenInGame(!Track->GetArrayField(TEXT("visible"))[K]->AsBool());
    }

    const TSharedPtr<FJsonObject> LightTracks = Scene->GetObjectField(TEXT("lights"));
    for (const auto& Pair : Lights)
    {
        ULightComponent* Light = Pair.Value.Get();
        if (!Light) continue;
        float Level = 100.f;
        if (LightTracks->HasField(Pair.Key))
        {
            const auto& Levels = LightTracks->GetObjectField(Pair.Key)->GetArrayField(TEXT("level"));
            Level = FMath::Lerp(Levels[K]->AsNumber(), Levels[K1]->AsNumber(), U);
        }
        Light->SetIntensity(LightBase[Pair.Key] * Level / 100.f);
    }

    const TSharedPtr<FJsonObject> SoundTracks = Scene->GetObjectField(TEXT("sounds"));
    for (const auto& Pair : Sounds)
    {
        UAudioComponent* Audio = Pair.Value.Get();
        if (!Audio) continue;
        bool bShouldPlay = false;
        float Offset = 0.f;
        if (SoundTracks->HasField(Pair.Key))
        {
            const TSharedPtr<FJsonObject> Track = SoundTracks->GetObjectField(Pair.Key);
            const auto& Volumes = Track->GetArrayField(TEXT("volume"));
            Audio->SetVolumeMultiplier(FMath::Lerp(Volumes[K]->AsNumber(), Volumes[K1]->AsNumber(), U) / 100.f);
            for (const TSharedPtr<FJsonValue>& PlayValue : Track->GetArrayField(TEXT("plays")))
            {
                const TSharedPtr<FJsonObject> PlayRange = PlayValue->AsObject();
                const float Start = PlayRange->GetNumberField(TEXT("start"));
                const TSharedPtr<FJsonValue> End = PlayRange->TryGetField(TEXT("end"));
                const bool bOpen = !End.IsValid() || End->IsNull() || Local < End->AsNumber();
                if (Local >= Start && bOpen) { bShouldPlay = true; Offset = Local - Start; }
            }
        }
        // Sound runs in real time, so it only plays while the player does.
        bShouldPlay = bShouldPlay && bPlaying;
        if (bShouldPlay && !Audio->IsPlaying()) Audio->Play(Offset);
        if (!bShouldPlay && Audio->IsPlaying()) Audio->Stop();
    }
}

void UKinemaBakedPlayerComponent::EndPlay(const EEndPlayReason::Type Reason)
{
    for (const auto& Pair : Objects)
    {
        if (AActor* Actor = Pair.Value.Get())
        {
            const FBase& Base = ObjectBase[Pair.Key];
            Actor->SetActorLocation(Base.Location);
            Actor->SetActorRotation(Base.Rotation);
            Actor->SetActorScale3D(Base.Scale);
            Actor->SetActorHiddenInGame(Base.bHidden);
        }
    }
    for (const auto& Pair : Lights) if (ULightComponent* Light = Pair.Value.Get()) Light->SetIntensity(LightBase[Pair.Key]);
    for (const auto& Pair : Sounds) if (UAudioComponent* Audio = Pair.Value.Get()) Audio->Stop();
    Super::EndPlay(Reason);
}
