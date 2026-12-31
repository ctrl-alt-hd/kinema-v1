// Kinema for Unreal Engine: skeleton. NOT COMPILED OR RUN. See README.md in this folder.
//
// Plays baked Kinema tracks (`kinema bake`) on a camera actor and on the
// actors whose names the script declares.
//
// Kinema is right-handed, y up, meters. Unreal is left-handed, z up,
// centimeters, +X forward: a Kinema point (x, y, z) is the Unreal point
// (-z, x, y) * 100. Kinema's field of view is vertical; Unreal's is
// horizontal, so it is converted with the camera's aspect ratio.

#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "Dom/JsonObject.h"
#include "KinemaBakedPlayerComponent.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FKinemaNamedEvent, FName, Name);
DECLARE_DYNAMIC_MULTICAST_DELEGATE(FKinemaEnded);

UCLASS(ClassGroup = (Kinema), meta = (BlueprintSpawnableComponent))
class UKinemaBakedPlayerComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UKinemaBakedPlayerComponent();

    /** Path to the output of `kinema bake`. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinema")
    FFilePath BakedFile;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinema")
    TObjectPtr<class ACameraActor> Camera;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinema")
    bool bPlayOnBeginPlay = true;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinema")
    bool bLoop = false;

    UPROPERTY(BlueprintAssignable, Category = "Kinema") FKinemaNamedEvent OnCue;
    UPROPERTY(BlueprintAssignable, Category = "Kinema") FKinemaNamedEvent OnWait;
    UPROPERTY(BlueprintAssignable, Category = "Kinema") FKinemaEnded OnEnded;

    UFUNCTION(BlueprintCallable, Category = "Kinema") void Play();
    UFUNCTION(BlueprintCallable, Category = "Kinema") void Pause();
    UFUNCTION(BlueprintCallable, Category = "Kinema") void Seek(float Seconds);
    /** Opens the gate playback is stopped at, if it waits for this event. */
    UFUNCTION(BlueprintCallable, Category = "Kinema") bool Signal(FName Event);

    UFUNCTION(BlueprintPure, Category = "Kinema") float GetTime() const { return Time; }
    UFUNCTION(BlueprintPure, Category = "Kinema") float GetDuration() const { return Duration; }
    UFUNCTION(BlueprintPure, Category = "Kinema") FName GetWaitingFor() const { return WaitingFor; }
    /** Declared names this level does not have, e.g. "light key". */
    UFUNCTION(BlueprintPure, Category = "Kinema") const TArray<FString>& GetUnbound() const { return Unbound; }

    static FVector ToUnreal(double X, double Y, double Z) { return FVector(-Z, X, Y) * 100.0; }

protected:
    virtual void BeginPlay() override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

private:
    struct FBase { FVector Location; FRotator Rotation; bool bHidden; FVector Scale; };

    void Apply();
    AActor* FindByName(const FString& Name) const;

    TSharedPtr<FJsonObject> Data;
    TMap<FString, TWeakObjectPtr<AActor>> Objects;
    TMap<FString, TWeakObjectPtr<class ULightComponent>> Lights;
    TMap<FString, TWeakObjectPtr<class UAudioComponent>> Sounds;
    TMap<FString, FBase> ObjectBase;
    TMap<FString, float> LightBase;
    TSet<int32> Passed;
    TArray<FString> Unbound;
    float Time = 0.f;
    float Duration = 0.f;
    bool bPlaying = false;
    FName WaitingFor;
};
