// React picks its production or development build from NODE_ENV at the moment it is first
// loaded. This file is imported before React so that the server and the browser run the same
// build. Set NODE_ENV=development to get React's detailed warnings while working on the page.

process.env.NODE_ENV ||= 'production';
