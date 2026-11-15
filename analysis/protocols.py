"""Capture semantics shared by the API, worker, and standalone analysis."""

LEGACY_FLEXION_PROTOCOL = "upper-body-side-v2"
RAISED_FLEXION_PROTOCOL = "upper-body-side-raised-v1"
COMFORT_FLEXION_PROTOCOL = "upper-body-side-comfort-v1"
ABDUCTION_PROTOCOL = "upper-body-front-abduction-v1"
EXTERNAL_ROTATION_PROTOCOL = "upper-body-front-external-rotation-v1"
MOVEMENT_PROTOCOLS = {
    "shoulder_flexion": LEGACY_FLEXION_PROTOCOL,
    "shoulder_abduction": ABDUCTION_PROTOCOL,
    "shoulder_external_rotation": EXTERNAL_ROTATION_PROTOCOL,
}


def resolve_protocol(movement_id: str, capture_protocol: str | None = None) -> str:
    if movement_id not in MOVEMENT_PROTOCOLS:
        raise ValueError("지원하지 않는 동작입니다.")
    if capture_protocol is None:
        return MOVEMENT_PROTOCOLS[movement_id]
    if movement_id == "shoulder_external_rotation" and capture_protocol == EXTERNAL_ROTATION_PROTOCOL:
        return capture_protocol
    if movement_id == "shoulder_flexion" and capture_protocol in (RAISED_FLEXION_PROTOCOL, COMFORT_FLEXION_PROTOCOL):
        return capture_protocol
    raise ValueError("해당 동작에서 지원하지 않는 촬영 프로토콜입니다.")
