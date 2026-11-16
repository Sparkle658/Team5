"""Public recording contracts. Missing pain/measurement values are not zero."""
from __future__ import annotations

from datetime import date, datetime
import re
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, field_validator, model_validator

Identifier = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")]
Pain = Annotated[int, Field(strict=True, ge=0, le=10)]
# Keep omitted additions out of old request hashes and saved legacy observations.
SYMPTOM_TIMING_FIELDS = (
    "pain_before_recorded_at", "pain_before_source", "pain_after", "pain_after_recorded_at",
    "pain_after_source", "pain_phases", "pain_after_duration", "completion_status", "stop_reason", "pain_onset",
)
SYMPTOM_ADDITIVE_FIELDS = (*SYMPTOM_TIMING_FIELDS, "other_pain_location", "other_pain_score", "shoulder_pain", "shoulder_pain_before", "arm_tingling_score")


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class EmailCredentials(Contract):
    email: EmailStr = Field(max_length=254)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        return value.strip().lower() if isinstance(value, str) else value


class LoginRequest(EmailCredentials):
    password: SecretStr = Field(min_length=1, max_length=128)


MIN_BIRTH_YEAR = 1900


class RegisterRequest(EmailCredentials):
    password: SecretStr = Field(min_length=4, max_length=128)
    nickname: str = Field(min_length=1, max_length=30)
    # Older clients omit both fields; a new registration supplies the complete pair.
    birth_year: int | None = Field(default=None, strict=True, ge=MIN_BIRTH_YEAR)
    sex: Literal["male", "female"] | None = None

    @field_validator("nickname", mode="before")
    @classmethod
    def trim_nickname(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("birth_year")
    @classmethod
    def not_in_future(cls, value):
        if value is not None and value > date.today().year:
            raise ValueError("출생연도는 올해보다 늦을 수 없어요.")
        return value

    @model_validator(mode="after")
    def complete_profile(self):
        if {"birth_year", "sex"} & self.model_fields_set:
            if self.birth_year is None or self.sex is None:
                raise ValueError("출생연도와 성별을 함께 입력해 주세요.")
        return self


class ProfilePatch(Contract):
    nickname: str = Field(min_length=1, max_length=30)

    @field_validator("nickname", mode="before")
    @classmethod
    def trim_nickname(cls, value):
        return value.strip() if isinstance(value, str) else value


class PeerProfile(Contract):
    """Birth year and sex used only for the age/sex norm comparison in the app."""
    birth_year: int = Field(strict=True, ge=MIN_BIRTH_YEAR)
    sex: Literal["male", "female"]

    @field_validator("birth_year")
    @classmethod
    def not_in_future(cls, value):
        if value > date.today().year:
            raise ValueError("출생연도는 올해보다 늦을 수 없어요.")
        return value


class PeerProfileResponse(Contract):
    birth_year: int | None = None
    sex: Literal["male", "female"] | None = None


class PasswordChange(Contract):
    current_password: SecretStr = Field(min_length=1, max_length=128)
    new_password: SecretStr = Field(min_length=4, max_length=128)


class AccountWithdrawal(Contract):
    current_password: SecretStr = Field(min_length=1, max_length=128)


class MemberResponse(Contract):
    id: Identifier
    email: str
    nickname: str


class LoginResponse(Contract):
    user: MemberResponse
    token: str
    expires_at: str


MovementId = Literal["shoulder_flexion", "shoulder_abduction", "shoulder_external_rotation"]


class CaptureSetup(Contract):
    # Missing in setups saved before abduction existed; those were all side-view flexion.
    movement_id: MovementId = "shoulder_flexion"
    # Omitted for legacy captures and gallery videos: never infer it from app version.
    capture_protocol: Literal["upper-body-side-raised-v1", "upper-body-side-comfort-v1", "upper-body-front-external-rotation-v1"] | None = None
    side: Literal["left", "right"]
    facing_direction: Literal["left", "right"]
    # Kept in the wire format for older clients; new analyses have one capture mode.
    reference_mode: Literal["none"] = "none"
    lens_height_cm: float | None = Field(default=None, gt=0, le=300)
    distance_cm: float | None = Field(default=None, gt=0, le=2000)
    tripod_used: bool = False
    side_view_confirmed: bool = False
    level_confirmed: bool = False
    # In-app recordings: phone roll from the motion sensor (median |roll| and its range while
    # recording). Arm angles use the screen vertical, so roll adds directly to them.
    device_roll_deg: float | None = Field(default=None, ge=0, le=90)
    device_roll_range_deg: float | None = Field(default=None, ge=0, le=180)
    # Acquisition metadata is unknown for old/gallery videos unless explicitly supplied.
    camera_facing: Literal["front", "back"] | None = None
    video_mirrored: bool | None = Field(default=None, strict=True)
    # Patient confirmation only; this is not automated pose verification.
    external_rotation_setup_confirmed: bool = Field(default=False, strict=True)
    lighting: str = Field(default="", max_length=200)
    clothing: str = Field(default="", max_length=200)
    notes: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def validate_movement_protocol(self):
        if self.capture_protocol is not None:
            from analysis.protocols import resolve_protocol
            resolve_protocol(self.movement_id, self.capture_protocol)
        return self


class StoredCaptureSetup(CaptureSetup):
    """Read/save previously analysed records without rewriting their measurement basis.

    AnalysisCreate deliberately uses CaptureSetup, not this archive contract.
    """
    reference_mode: Literal["none", "aruco_pair"] = "none"


class PainOnset(Contract):
    """A patient-selected video time; angle is resolved from server analysis."""
    video_id: Identifier
    time_s: float = Field(strict=True, ge=0, le=60)
    source: Literal["video_review"]
    reported_at: datetime

    @field_validator("reported_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("통증 시점 입력 시각에 시간대가 필요합니다.")
        return value.astimezone(ZoneInfo("Asia/Seoul"))


class Symptoms(Contract):
    pain_before: Pain | None = None
    shoulder_pain_before: bool | None = Field(default=None, strict=True)
    pain_during: Pain | None = None
    pain_before_recorded_at: datetime | None = None
    pain_before_source: Literal["before_recording", "recalled"] | None = None
    pain_after: Pain | None = None
    # Presence and intensity are independent: yes need not invent a slider value.
    shoulder_pain: bool | None = Field(default=None, strict=True)
    pain_after_recorded_at: datetime | None = None
    pain_after_source: Literal["after_recording", "recalled"] | None = None
    pain_phases: list[Literal["raising", "top", "lowering", "after_movement", "none"]] = Field(default_factory=list, max_length=5)
    pain_after_duration: Literal["none", "under_1_min", "1_to_10_min", "10_to_30_min", "over_30_min", "ongoing", "unknown"] | None = None
    completion_status: Literal["completed", "stopped"] | None = None
    stop_reason: Literal["pain", "tingling", "weakness", "fatigue", "technical", "other"] | None = None
    pain_onset: PainOnset | None = None
    pain_regions: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=50)
    other_pain_location: str = Field(default="", max_length=1000)
    other_pain_score: Pain | None = None
    group_pain: dict[Literal["neck", "shoulder", "back"], Pain | None] = Field(default_factory=dict)
    neck_pain: bool | None = None
    arm_tingling: bool | None = None
    arm_tingling_score: Pain | None = None
    situations: list[Annotated[str, Field(max_length=200)]] = Field(default_factory=list, max_length=30)
    treatments: list[Annotated[str, Field(max_length=200)]] = Field(default_factory=list, max_length=30)
    exercise: str = Field(default="", max_length=2000)
    notes: str = Field(default="", max_length=5000)

    @field_validator("pain_before_recorded_at", "pain_after_recorded_at")
    @classmethod
    def assessment_timezone(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("통증 입력 시각에 시간대가 필요합니다.")
        return value.astimezone(ZoneInfo("Asia/Seoul"))

    @field_validator("pain_phases")
    @classmethod
    def distinct_pain_phases(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("통증 발생 단계는 중복해서 선택할 수 없습니다.")
        if "none" in value and len(value) > 1:
            raise ValueError("통증 없음은 다른 통증 발생 단계와 함께 선택할 수 없습니다.")
        return value

    @model_validator(mode="after")
    def stop_reason_requires_stopped(self):
        if self.other_pain_score is not None and not self.other_pain_location.strip():
            raise ValueError("기타 통증 점수를 기록하려면 통증 부위를 입력합니다.")
        if self.stop_reason is not None and self.completion_status != "stopped":
            raise ValueError("중단 이유는 동작을 중단한 경우에만 기록합니다.")
        if self.pain_onset is not None and "none" in self.pain_phases:
            raise ValueError("통증 시작 시점은 통증 없음과 함께 기록할 수 없습니다.")
        return self


class AnalysisCreate(Contract):
    request_id: Identifier
    video_id: Identifier
    setup: CaptureSetup


class SessionCreate(Contract):
    request_id: Identifier
    # New records are calendar dates; legacy timestamps retain their exact canonical form.
    captured_at: date | datetime
    movement_id: MovementId = "shoulder_flexion"
    setup: StoredCaptureSetup
    video_id: Identifier | None = None
    analysis_id: Identifier | None = None
    symptoms: Symptoms = Field(default_factory=Symptoms)

    @field_validator("captured_at", mode="before")
    @classmethod
    def parse_record_date(cls, value):
        if isinstance(value, str):
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                return date.fromisoformat(value)
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        if isinstance(value, (date, datetime)):
            return value
        raise ValueError("기록 날짜는 연도-월-일 형식으로 입력합니다.")

    @field_validator("captured_at")
    @classmethod
    def require_timezone(cls, value: date | datetime) -> date | datetime:
        if not isinstance(value, datetime):
            return value
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("촬영 시각에 시간대가 필요합니다.")
        return value.astimezone(ZoneInfo("Asia/Seoul"))

    @model_validator(mode="after")
    def require_video_for_analysis(self):
        if self.analysis_id and not self.video_id:
            raise ValueError("분석 결과를 연결하려면 영상 ID가 필요합니다.")
        if self.setup.movement_id != self.movement_id:
            raise ValueError("기록의 동작과 촬영 조건의 동작이 다릅니다.")
        return self


class SessionPatch(Contract):
    symptoms: Symptoms | None = None
    setup: StoredCaptureSetup | None = None
    analysis_id: Identifier | None = None


class MetricQuality(Contract):
    status: Literal["available", "caution", "unavailable"]
    valid_duration_ratio: float = Field(ge=0, le=1)
    valid_rep_count: int = Field(ge=0)
    longest_missing_seconds: float = Field(ge=0)
    reasons: list[str]
    baseline_valid: bool
    validation_status: Literal["unvalidated"] = "unvalidated"


class MetricResult(Contract):
    value: float | None
    baseline: float | None
    change: float | None
    unit: Literal["deg", "ratio"] = "deg"
    reference: Literal["thorax_surface_marker_axis", "camera_vertical", "upperarm_forearm", "contralateral_forearm_projection"] | None = None
    quality: MetricQuality


class AnalysisMetrics(Contract):
    # Archived v1/v2 results may contain these; new analysis does not produce them.
    arm_trunk_angle_deg: MetricResult | None = None
    trunk_tilt_deg: MetricResult | None = None
    head_trunk_angle_deg: MetricResult | None = None
    # Optional to keep saved v1 analyses readable without fabricated new values.
    arm_elevation_deg: MetricResult | None = None
    elbow_angle_deg: MetricResult | None = None
    shoulder_rise_ratio: MetricResult | None = None
    external_rotation_deg: MetricResult | None = None

    @model_validator(mode="after")
    def require_measurement(self):
        # A valid unavailable measurement still has a MetricResult with quality reasons.
        if not any(getattr(self, name) is not None for name in type(self).model_fields):
            raise ValueError("분석 결과에는 측정값 또는 측정 불가 사유가 필요합니다.")
        return self


class HealthResponse(Contract):
    status: Literal["ok"]


class MovementResponse(Contract):
    id: Identifier
    name: str
    enabled: bool
    description: str | None = None
    instructions: list[str] | None = None
    protocol_version: str | None = None


class VideoLimitsResponse(Contract):
    max_bytes: int = Field(gt=0)
    max_duration_seconds: float = Field(gt=0)
    max_dimension: int | None = Field(default=None, gt=0)
    extensions: list[str]
    codecs: list[str] = Field(default_factory=list)


class MovementCatalogResponse(Contract):
    movements: list[MovementResponse]
    limits: VideoLimitsResponse


class VideoResponse(Contract):
    """Only public metadata and relative media URLs; no storage path fields."""

    id: Identifier
    original_filename: str
    duration_seconds: float = Field(gt=0, le=60)
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    rotation: float
    size_bytes: int = Field(gt=0)
    playback_url: str
    thumbnail_url: str
    codec: Literal["h264", "hevc"] | None = None
    validation: Literal["full_decode_passed"] | None = None
    # Old uploads retain their response shape and must not imply frame/time alignment.
    pain_timeline_verified: bool = False
    sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


class AnalysisResultResponse(BaseModel):
    """Validate core measurements and preserve versioned pipeline provenance."""

    model_config = ConfigDict(extra="allow", allow_inf_nan=False)
    metrics: AnalysisMetrics
    versions: dict[str, str]
    repetitions: list[dict[str, Any]]
    processing_seconds: float | None = Field(default=None, ge=0)


class AnalysisResponse(Contract):
    id: Identifier
    video_id: Identifier
    setup: StoredCaptureSetup
    status: Literal["queued", "processing", "completed", "failed"]
    progress: float = Field(ge=0, le=1)
    error: str | None
    result: AnalysisResultResponse | None
    # The existing ISO strings are kept verbatim (including their UTC offset).
    created_at: str
    updated_at: str


class PainOnsetObservation(Contract):
    analysis_id: Identifier | None
    time_s: float = Field(ge=0, le=60)
    frame_time_s: float | None = Field(default=None, ge=0)
    angle_deg: float | None = Field(default=None, ge=-90, le=180)
    angle_reference: Literal["camera_vertical", "external_rotation_2d"] = "camera_vertical"
    status: Literal["available", "unavailable"]
    reason: str | None = None
    sampling_delta_s: float | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def angle_matches_reference(self):
        if self.angle_deg is not None:
            lower, upper = (-90, 90) if self.angle_reference == "external_rotation_2d" else (0, 180)
            if not lower <= self.angle_deg <= upper:
                raise ValueError("각도가 해당 측정 기준의 범위를 벗어났습니다.")
        return self


class SessionResponse(Contract):
    id: Identifier
    participant_id: Identifier
    captured_at: str
    movement_id: Identifier
    setup: StoredCaptureSetup
    symptoms: Symptoms
    video_id: Identifier | None
    analysis_id: Identifier | None
    protocol_version: str
    created_at: str
    updated_at: str
    video: VideoResponse | None
    analysis: AnalysisResponse | None
    analysis_history: list[AnalysisResponse]
    comparison_key: str = Field(pattern=r"^[a-f0-9]{64}$")
    pain_onset_observation: PainOnsetObservation | None = None


class SessionListResponse(Contract):
    items: list[SessionResponse]
    total: int = Field(ge=0)


class NotificationDevice(Contract):
    installation_id: str = Field(min_length=8, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")
    expo_push_token: str = Field(min_length=20, max_length=256, pattern=r"^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$")
    platform: Literal["ios", "android"]


class NotificationResponse(Contract):
    id: Identifier
    session_id: Identifier
    analysis_id: Identifier
    status: Literal["completed", "failed"]
    title: str
    body: str
    created_at: str
    read_at: str | None


class NotificationListResponse(Contract):
    items: list[NotificationResponse]
    unread_count: int = Field(ge=0)
