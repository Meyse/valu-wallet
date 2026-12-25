// Home art from Figma "Screens V3" (Home 2078:34913), as exported. Do not redraw.
// requestsHero: the 48 x 48 icon over "Requests & Credentials". rowChevron: the 20 x 20 chevron of an activity row.
export const HOME_SVG = {
  requestsHero: "<svg width=\"48\" height=\"48\" viewBox=\"0 0 48 48\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\"><g id=\"Frame\"><path id=\"Vector\" d=\"M8.04304 37.243V35.643C8.04304 29.4574 13.0575 24.443 19.243 24.443\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke=\"#EBEBEB\"/><path id=\"Vector_2\" d=\"M30.1294 24.9445C31.1563 23.817 32.9304 23.817 33.9572 24.9445C34.4763 25.5144 35.2222 25.8234 35.9921 25.7874C37.5155 25.7162 38.7701 26.9707 38.6989 28.4941C38.6629 29.264 38.9718 30.0099 39.5417 30.529C40.6693 31.5559 40.6693 33.3299 39.5417 34.3568C38.9718 34.8759 38.6629 35.6218 38.6989 36.3917C38.7701 37.9151 37.5155 39.1696 35.9921 39.0984C35.2222 39.0624 34.4763 39.3714 33.9572 39.9413C32.9304 41.0688 31.1563 41.0688 30.1294 39.9413C29.6104 39.3714 28.8644 39.0624 28.0945 39.0984C26.5712 39.1696 25.3166 37.9151 25.3878 36.3917C25.4238 35.6218 25.1149 34.8759 24.5449 34.3568C23.4174 33.3299 23.4174 31.5559 24.5449 30.529C25.1149 30.0099 25.4238 29.264 25.3878 28.4941C25.3166 26.9707 26.5712 25.7162 28.0945 25.7874C28.8644 25.8234 29.6104 25.5144 30.1294 24.9445Z\" stroke-width=\"1.6\" stroke=\"#EBEBEB\"/><path id=\"Vector_3\" d=\"M29.4251 32.4431L31.1707 34.1886L34.6616 30.6977\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke=\"#EBEBEB\"/><path id=\"Vector_4\" d=\"M19.243 24.443C22.7776 24.443 25.643 21.5776 25.643 18.043C25.643 14.5084 22.7776 11.643 19.243 11.643C15.7084 11.643 12.843 14.5084 12.843 18.043C12.843 21.5776 15.7084 24.443 19.243 24.443Z\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke=\"#EBEBEB\"/></g></svg>",
  rowChevron: "<svg width=\"20\" height=\"20\" viewBox=\"0 0 20 20\" fill=\"none\" xmlns=\"http://www.w3.org/2000/svg\"><g id=\"Vectors\"><path id=\"Vector\" d=\"M14 15L19 10L14 5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke=\"white\"/></g></svg>",
};

// Hexagon pattern behind the top of Home: the Figma group "Rows" at 5 % opacity, cut to the
// 393 x 329 area of the frame it covers.
// light: the same lines, dark on the light page colour. The pictures are opaque.
export const HEX_BACKGROUND = {
  source: {dark: require("../assets/home/hexBackground.png"), light: require("../assets/home/hexBackgroundLight.png")}, // by useScheme()
  aspectRatio: 1179 / 988,
};
