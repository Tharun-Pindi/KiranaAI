/**
 * Tailwind CSS configuration for KiranaAI.
 * Uses Tailwind v3 and integrates the premium light color palette defined in the PRD.
 */
module.exports = {
  content: [
    './index.html',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        background: '#F7F8F6', // premium light background
        surface: '#FFFFFF', // card / panel surface
        primary: '#17211D', // primary text / headings
        secondary: '#748078', // secondary text
        accent: '#16845B', // primary accent (buttons, links)
        softGreen: '#E9F5EF', // soft green UI elements
        softBlue: '#EDF3FA', // soft blue UI elements
        border: '#E8ECE9', // border / divider color
        warning: '#FFF5E6', // warning alerts background
        danger: '#FCEDEC', // danger alerts background
      },
    },
  },
  plugins: [],
};
