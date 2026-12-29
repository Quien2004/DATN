import React from "react";
import Svg, { Path, Circle, G } from "react-native-svg";
import { StyleSheet } from "react-native";

export default function Landscape() {
  return (
    <Svg
      viewBox="0 0 360 215"
      preserveAspectRatio="none"
      height="100%"
      width="100%"
      style={StyleSheet.absoluteFill}
    >
      <Circle cx="282" cy="76" r="51" fill="#fff5c3" opacity=".42" />
      <Circle cx="282" cy="76" r="36" fill="#ffdc88" />
      <Path
        d="M196 55q6 -1 10 5q2 -7 10 -8M224 36q6 0 9 5q3 -7 10 -7M244 64q5 0 7 4q2 -5 7 -6"
        stroke="#275950"
        fill="none"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <Path
        d="M65 160Q131 148 179 129T254 107Q267 104 291 91T360 78V215H0Z"
        fill="#9fcfc1"
      />
      <Path d="M0 150Q96 171 168 153T261 130T360 98V215H0Z" fill="#65ab98" />
      <Path d="M0 164Q100 161 186 178T360 127V215H0Z" fill="#367c70" />
      {[275, 297, 317, 345, 330, 254, 235].map((x, i) => (
        <G
          key={x}
          transform={
            "translate(" +
            x +
            " " +
            (174 - (x - 240) * 0.31) +
            ") scale(" +
            [0.58, 0.77, 1, 0.8, 1.21, 0.4, 0.5][i] +
            ")"
          }
        >
          <Path
            d="M0 -64L-9 -40L-5 -42L-15 -22L-9 -25L-19 -4H-2V8H2V-4H19L9 -25L15 -22L5 -42L9 -40Z"
            fill="#19574e"
          />
        </G>
      ))}
      <Path
        d="M0 150C90 143 127 182 190 176S303 128 360 137V215H0Z"
        fill="#19574e"
      />
    </Svg>
  );
}
