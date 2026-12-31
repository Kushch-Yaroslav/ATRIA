from http.server import BaseHTTPRequestHandler, HTTPServer
class Page(BaseHTTPRequestHandler):
 def do_GET(self):
  self.send_response(200)
  self.send_header('Content-Type','application/javascript' if self.path=='/paint.js' else 'text/html')
  self.end_headers()
  self.wfile.write((b'''const c=document.querySelector("canvas").getContext("2d");c.font="bold 77px Arial";c.fillStyle="#14467b";c.fillText("PLUTO 317",50,128);''' if self.path=='/paint.js' else b'''<!doctype html><title>Ticket</title><h1>Ticket</h1><canvas width="620" height="192"></canvas><script src="/paint.js"></script>'''))
HTTPServer(('127.0.0.1',45977),Page).serve_forever()
