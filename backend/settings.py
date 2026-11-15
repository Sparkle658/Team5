"""Shared local-server settings; never create storage during import."""
from __future__ import annotations

import os
from pathlib import Path

from analysis.protocols import COMFORT_FLEXION_PROTOCOL, RAISED_FLEXION_PROTOCOL, resolve_protocol

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("TEAM5_DATA_DIR", ROOT / "data")).expanduser().resolve()
MAX_BYTES = 200 * 1024 * 1024
MAX_DURATION = 60.0
PROTOCOL_VERSION = "upper-body-side-v2"
MOVEMENT_ID = "shoulder_flexion"
ABDUCTION_ID = "shoulder_abduction"
ABDUCTION_PROTOCOL_VERSION = "upper-body-front-abduction-v1"
EXTERNAL_ROTATION_ID = "shoulder_external_rotation"
EXTERNAL_ROTATION_PROTOCOL_VERSION = "upper-body-front-external-rotation-v1"
PROTOCOL_VERSIONS = {MOVEMENT_ID: PROTOCOL_VERSION, ABDUCTION_ID: ABDUCTION_PROTOCOL_VERSION,
                     EXTERNAL_ROTATION_ID: EXTERNAL_ROTATION_PROTOCOL_VERSION}


def movement_catalog() -> dict:
    return {
        "movements": [
            {"id": MOVEMENT_ID, "name": "팔 앞으로 들기", "enabled": True,
             "protocol_version": PROTOCOL_VERSION,
             "description": "상체 측면 영상에서 팔의 각도·동작 시간을 기록합니다. 흉곽 표식 두 개를 사용할 때만 표식 기준 팔·몸통·머리 지표를 추가합니다.",
             "instructions": [
                 "후면 기본 카메라를 세로로 놓고 기본 줌을 사용하세요. 렌즈 중심을 어깨 높이에 맞춰 삼각대에 고정하고, 위아래로 기울이지 마세요.",
                 "측정할 팔이 휴대폰에 가까운 정측면으로 서세요. 선택한 측정 팔과 화면에서 얼굴이 향하는 왼쪽·오른쪽은 서로 다른 항목입니다.",
                 "약 2m에서 시작해 거리를 조절하세요. 머리·귀·어깨·팔꿈치·손목·아래쪽 갈비뼈와 팔의 전체 이동 경로가 화면 안에 들어와야 합니다. 골반·다리는 촬영할 필요가 없습니다.",
                 "녹화 전에 팔을 편안한 범위에서 한 번 들어 보세요. 팔이 앞으로 나왔을 때와 높이 올라갔을 때도 손끝이 잘리지 않도록 가장자리에 5–10% 여백을 남기세요.",
                 "귀를 가리는 머리카락을 정리하고, 어깨와 팔의 윤곽이 보이는 옷을 입으세요. 밝은 곳에서 혼자 촬영하고, 창문이나 강한 빛을 등지지 마세요.",
                 "표식 없이 촬영하면 화면 수직선 기준 팔 각도를 측정합니다. 몸통 상대각·몸통 기울기·어깨 상승을 함께 보려면 흉곽 표식 모드를 선택하고 지정된 표식 0·1을 사용하세요.",
                 "표식 모드에서는 카메라 쪽 가슴 옆면의 겨드랑이 아래에 0번, 같은 쪽 아래 갈비뼈 부근에 1번을 붙이세요. 두 표식을 몸에 맞는 옷 위에 세로로 배치하고 팔을 들 때도 보이게 하세요. 표식은 척추의 해부학적 위치를 뜻하지 않습니다.",
                 "촬영 버튼을 누르면 음성으로 구도를 확인한 뒤 녹화가 시작됩니다. 시작 안내 뒤 첫 3초는 팔을 편하게 내리고 평소 자세로 멈추세요. 등을 일부러 펴거나 턱을 당기지 마세요.",
                 "정지 안내가 끝나면 팔을 앞으로 약 2초 동안 들고 약 2초 동안 내리세요. 편안한 범위에서 최대 3회 반복하고, 매번 팔을 내린 뒤 잠깐 멈추세요. 불편하면 즉시 중단하세요.",
                 "시선은 몸이 향한 방향의 눈높이에 두세요. 휴대폰을 보려고 목을 돌리거나, 귀가 가려진다고 몸을 비틀지 마세요. 가림은 해당 지표의 측정 제한으로 남깁니다.",
                 "촬영 뒤 미리보기에서 첫 3초 정지·전체 팔 궤적·영상 흔들림·표식 가림을 확인하세요. 잘린 영상은 다시 촬영하고, 동작 중 통증과 메모는 실제 경험대로 입력하세요.",
             ]},
            {"id": ABDUCTION_ID, "name": "팔 옆으로 들기", "enabled": True,
             "protocol_version": ABDUCTION_PROTOCOL_VERSION,
             "description": "상체 정면 영상에서 팔을 옆으로 드는 각도·동작 시간을 기록합니다. 팔이 화면과 같은 평면에서 움직이므로 표식 없이 측정합니다.",
             "instructions": [
                 "후면 기본 카메라를 세로로 놓고 기본 줌을 사용하세요. 렌즈 중심을 어깨 높이에 맞춰 삼각대에 고정하고, 위아래로 기울이지 마세요.",
                 "카메라를 정면으로 마주 보고 서세요. 몸을 비스듬히 돌리지 말고 양어깨가 화면과 나란하게 보이게 하세요.",
                 "약 2m에서 시작해 거리를 조절하세요. 머리·양어깨·팔꿈치·손목과 머리 위까지 올린 손끝이 모두 화면 안에 들어와야 합니다.",
                 "녹화 전에 팔을 옆으로 편안한 범위까지 한 번 들어 보세요. 손끝이 화면 위·옆 가장자리에 닿지 않게 5–10% 여백을 남기세요.",
                 "어깨와 팔의 윤곽이 보이는 옷을 입으세요. 밝은 곳에서 혼자 촬영하고, 창문이나 강한 빛을 등지지 마세요.",
                 "촬영 버튼을 누르면 음성으로 구도를 확인한 뒤 녹화가 시작됩니다. 시작 안내 뒤 첫 3초는 팔을 편하게 내리고 평소 자세로 멈추세요.",
                 "안내 음성에 맞춰 측정할 팔을 손바닥이 아래를 향한 채 옆으로 천천히 올리고 내리세요. 편안한 범위에서 3회 반복하고, 매번 팔을 내린 뒤 잠깐 멈추세요. 불편하면 즉시 중단하세요.",
                 "팔을 들 때 몸을 반대쪽으로 기울이거나 어깨를 으쓱하지 않도록 평소처럼 움직이세요. 시선은 정면을 유지하세요.",
                 "촬영 뒤 미리보기에서 첫 3초 정지·전체 팔 궤적·영상 흔들림을 확인하세요. 잘린 영상은 다시 촬영하세요.",
             ]},
            {"id": EXTERNAL_ROTATION_ID, "name": "팔 바깥으로 돌리기", "enabled": True,
             "protocol_version": EXTERNAL_ROTATION_PROTOCOL_VERSION,
             "description": "서서 수행한 능동 외회전의 반복별 최대각과 평균을 정면 영상으로 추정합니다. 문헌의 59.1°는 스마트폰 진단 성능 검증 전 연구 참고값입니다.",
             "instructions": [
                 "전면 기본 카메라를 팔꿈치 높이 부근에 수평으로 고정하세요. 약 2m 앞에서 양어깨·팔꿈치·손목·골반과 손의 전체 이동 경로가 보이게 서세요.",
                 "검사할 위팔은 몸통 옆에 붙이고 팔꿈치를 90° 굽혀 아래팔이 앞을 향하게 하세요. 엄지는 위로, 반대 팔은 자연스럽게 아래로 내리세요.",
                 "촬영 전 옆모습으로 팔꿈치 자세를 확인하고 다시 정면으로 서세요. 이 확인은 실제 촬영 중 자세의 자동 검증을 뜻하지 않습니다.",
                 "처음 3초는 시작 자세로 정지하세요. 팔꿈치와 몸통을 유지하며 손을 바깥쪽으로 천천히 돌린 뒤 가능한 지점에서 잠시 멈추고 돌아오세요. 3회 안내합니다.",
                 "몸통을 돌리거나 팔꿈치를 옆으로 벌리지 마세요. 중립 자세가 어렵다면 억지로 맞추지 말고 가능한 시작 자세를 기록하세요.",
                 "손목·팔꿈치 가림, 반대 팔 움직임, 몸통 회전은 측정 제한으로 남습니다. 불편해 중단한 경우 촬영 후 이유와 통증을 기록하세요.",
             ]},
        ],
        "limits": {"max_bytes": MAX_BYTES, "max_duration_seconds": MAX_DURATION, "max_dimension": 4096,
                   "extensions": ["mp4", "mov", "m4v"], "codecs": ["h264", "hevc"]},
    }
