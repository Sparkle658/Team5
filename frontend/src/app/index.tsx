import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { getHealth } from "@/api/client";

export default function Home() {
  const [status, setStatus] = useState("확인 중…");

  useEffect(() => {
    getHealth()
      .then((res) => setStatus(res.status))
      .catch(() => setStatus("서버 연결 실패"));
  }, []);

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Text>서버 상태: {status}</Text>
    </View>
  );
}
