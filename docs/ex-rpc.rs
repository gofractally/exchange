/// @action serveSys
/// @brief Serve the exchange GraphQL API, GraphiQL and application files. Only a direct request on the exchange host can reveal session-specific data.
/// @param request HTTP request including the original host, path, method, headers and body.
/// @param socket Optional socket identifier supplied by the HTTP server. Unused on this route.
/// @param user Optional account authenticated by the HTTP server for this request. Other app hosts and forwarded requests get the public view.
/// @auth Only the native HTTP server can call this action.
/// @return The first matching HTTP response, or no reply if no route matched.
fn serveSys() {}
