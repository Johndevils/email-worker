export default {
  // =====================================================
  //                  EMAIL HANDLER
  // =====================================================
  async email(message, env, ctx) {
    try {
      const id = Date.now().toString();

      const from = message.from;
      const to = message.to;
      const subject = message.headers.get("subject") || "(No subject)";
      const date = new Date().toISOString();

      // ----- Read raw MIME email -----
      const rawResponse = new Response(message.raw);
      const buffer = await rawResponse.arrayBuffer();
      const raw = new TextDecoder("utf-8").decode(buffer);

      // ===== GET CONTENT & DECODE =====
      let body = "";
      let contentType = "text/plain";

      // Priority: text/plain
      const plainPart = raw.match(
        /Content-Type:\s*text\/plain[\s\S]*?\r?\n\r?\n([\s\S]*?)(\r?\n--|$)/i
      );

      if (plainPart) {
        const partFull = plainPart[0];
        let content = plainPart[1].trim();
        contentType = "text/plain";

        const encMatch = partFull.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i);
        const encoding = encMatch ? encMatch[1].toLowerCase().trim() : "";

        if (encoding === "quoted-printable") {
          body = decodeQuotedPrintableUtf8(content);
        } else if (encoding === "base64") {
          body = decodeBase64Utf8(content);
        } else {
          body = content;
        }
      } else {
        // Try text/html
        const htmlPart = raw.match(
          /Content-Type:\s*text\/html[\s\S]*?\r?\n\r?\n([\s\S]*?)(\r?\n--|$)/i
        );

        if (htmlPart) {
          const partFull = htmlPart[0];
          let content = htmlPart[1].trim();
          contentType = "text/html";

          const encMatch = partFull.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i);
          const encoding = encMatch ? encMatch[1].toLowerCase().trim() : "";

          if (encoding === "quoted-printable") {
            body = decodeQuotedPrintableUtf8(content);
          } else if (encoding === "base64") {
            body = decodeBase64Utf8(content);
          } else {
            body = content;
          }
        } else {
          body = raw;
          contentType = "text/plain";
        }
      }

      const emailData = JSON.stringify({
        id,
        from,
        to,
        subject,
        body,
        contentType,
        date
      });

      await env.EMAILS.put(id, emailData);
      console.log("📩 Email saved:", id);

    } catch (err) {
      console.error("❌ Email handler error:", err);
    }
  },

  // =====================================================
  //                  HTTP HANDLER (UI)
  // =====================================================
  async fetch(request, env) {
    const url = new URL(request.url);
    const params = url.searchParams;

    // =====================================================
    //                DELETE EMAIL
    // =====================================================
    if (params.get("delete")) {
      const id = params.get("delete");
      await env.EMAILS.delete(id);

      return new Response("Deleted", {
        status: 302,
        headers: { "Location": "/" }
      });
    }

    // =====================================================
    //                VIEW SINGLE EMAIL
    // =====================================================
    if (params.get("view")) {
      const id = params.get("view");
      const data = await env.EMAILS.get(id);

      if (!data) return new Response("Email not found", { status: 404 });

      const email = JSON.parse(data);
      const formattedDate = new Date(email.date).toLocaleString();

      let bodyContent = email.body;
      if (email.contentType === "text/html") {
        // For HTML emails, we'll render them in a sandboxed iframe for security
        bodyContent = `
          <div class="html-email">
            <iframe 
              srcdoc="${escapeHTML(email.body)}"
              sandbox="allow-same-origin"
              class="html-frame"
            ></iframe>
            <div class="raw-toggle">
              <button onclick="toggleRaw(this)">View Raw HTML</button>
              <pre class="raw-html" style="display:none">${escapeHTML(email.body)}</pre>
            </div>
          </div>
        `;
      } else {
        bodyContent = `<div class="plain-email">${escapeHTML(email.body).replace(/\n/g, '<br>')}</div>`;
      }

      const html = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>${escapeHTML(email.subject)} - Email Viewer</title>
          <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
          <style>
            :root {
              --primary: #4f46e5;
              --primary-dark: #4338ca;
              --secondary: #10b981;
              --danger: #ef4444;
              --warning: #f59e0b;
              --light: #f8fafc;
              --dark: #1e293b;
              --gray: #64748b;
              --gray-light: #e2e8f0;
              --border-radius: 12px;
              --shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
              --transition: all 0.3s ease;
            }

            * {
              margin: 0;
              padding: 0;
              box-sizing: border-box;
            }

            body {
              font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
              background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
              color: var(--dark);
              line-height: 1.6;
              min-height: 100vh;
              padding: 20px;
            }

            .container {
              max-width: 1200px;
              margin: 0 auto;
            }

            .header {
              display: flex;
              justify-content: space-between;
              align-items: center;
              margin-bottom: 30px;
              padding-bottom: 20px;
              border-bottom: 2px solid var(--gray-light);
            }

            .header h1 {
              color: var(--primary);
              font-size: 28px;
              display: flex;
              align-items: center;
              gap: 10px;
            }

            .btn {
              display: inline-flex;
              align-items: center;
              gap: 8px;
              padding: 10px 20px;
              background: var(--primary);
              color: white;
              border: none;
              border-radius: var(--border-radius);
              font-weight: 600;
              cursor: pointer;
              transition: var(--transition);
              text-decoration: none;
              font-size: 14px;
            }

            .btn:hover {
              background: var(--primary-dark);
              transform: translateY(-2px);
              box-shadow: var(--shadow);
            }

            .btn-danger {
              background: var(--danger);
            }

            .btn-danger:hover {
              background: #dc2626;
            }

            .email-view {
              background: white;
              border-radius: var(--border-radius);
              box-shadow: var(--shadow);
              overflow: hidden;
            }

            .email-header {
              background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
              color: white;
              padding: 30px;
            }

            .email-header h2 {
              font-size: 24px;
              margin-bottom: 15px;
              word-break: break-word;
            }

            .email-meta {
              display: grid;
              grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
              gap: 15px;
              background: rgba(255, 255, 255, 0.1);
              padding: 20px;
              border-radius: 8px;
              margin-top: 20px;
            }

            .meta-item {
              display: flex;
              flex-direction: column;
            }

            .meta-label {
              font-size: 12px;
              opacity: 0.8;
              margin-bottom: 5px;
              text-transform: uppercase;
              letter-spacing: 0.5px;
            }

            .meta-value {
              font-weight: 600;
              word-break: break-word;
            }

            .email-body {
              padding: 30px;
            }

            .plain-email {
              white-space: pre-wrap;
              font-size: 15px;
              line-height: 1.8;
              padding: 20px;
              background: var(--light);
              border-radius: 8px;
              border-left: 4px solid var(--secondary);
            }

            .html-email {
              background: white;
              border-radius: 8px;
              overflow: hidden;
            }

            .html-frame {
              width: 100%;
              height: 500px;
              border: none;
              border-radius: 8px;
              box-shadow: inset 0 0 10px rgba(0,0,0,0.1);
            }

            .raw-toggle {
              margin-top: 20px;
            }

            .raw-html {
              background: var(--dark);
              color: var(--light);
              padding: 20px;
              border-radius: 8px;
              overflow-x: auto;
              font-family: 'Courier New', monospace;
              font-size: 13px;
              margin-top: 10px;
            }

            .action-buttons {
              display: flex;
              gap: 10px;
              margin-top: 30px;
              padding-top: 20px;
              border-top: 1px solid var(--gray-light);
            }

            @media (max-width: 768px) {
              body {
                padding: 10px;
              }
              
              .header {
                flex-direction: column;
                gap: 15px;
                align-items: flex-start;
              }
              
              .email-meta {
                grid-template-columns: 1fr;
              }
              
              .action-buttons {
                flex-direction: column;
              }
              
              .btn {
                width: 100%;
                justify-content: center;
              }
            }
          </style>
          <script>
            function toggleRaw(button) {
              const rawHtml = button.nextElementSibling;
              if (rawHtml.style.display === 'none') {
                rawHtml.style.display = 'block';
                button.textContent = 'Hide Raw HTML';
                button.classList.add('active');
              } else {
                rawHtml.style.display = 'none';
                button.textContent = 'View Raw HTML';
                button.classList.remove('active');
              }
            }
          </script>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1><i class="fas fa-envelope-open-text"></i> Email Viewer</h1>
              <a href="/" class="btn"><i class="fas fa-arrow-left"></i> Back to Inbox</a>
            </div>

            <div class="email-view">
              <div class="email-header">
                <h2>${escapeHTML(email.subject)}</h2>
                <div class="email-meta">
                  <div class="meta-item">
                    <div class="meta-label"><i class="fas fa-user-circle"></i> From</div>
                    <div class="meta-value">${escapeHTML(email.from)}</div>
                  </div>
                  <div class="meta-item">
                    <div class="meta-label"><i class="fas fa-paper-plane"></i> To</div>
                    <div class="meta-value">${escapeHTML(email.to)}</div>
                  </div>
                  <div class="meta-item">
                    <div class="meta-label"><i class="fas fa-calendar-alt"></i> Date</div>
                    <div class="meta-value">${formattedDate}</div>
                  </div>
                  <div class="meta-item">
                    <div class="meta-label"><i class="fas fa-file-alt"></i> Content Type</div>
                    <div class="meta-value">${email.contentType}</div>
                  </div>
                </div>
              </div>

              <div class="email-body">
                <h3 style="margin-bottom: 15px; color: var(--gray);">
                  <i class="fas fa-align-left"></i> Content
                </h3>
                ${bodyContent}
              </div>

              <div class="action-buttons">
                <a href="/?delete=${email.id}" class="btn btn-danger" onclick="return confirm('Are you sure you want to delete this email? This action cannot be undone.')">
                  <i class="fas fa-trash-alt"></i> Delete Email
                </a>
                <a href="mailto:${escapeHTML(email.from)}?subject=Re: ${escapeHTML(email.subject)}" class="btn" style="background: var(--secondary);">
                  <i class="fas fa-reply"></i> Reply
                </a>
                <button class="btn" onclick="window.print()" style="background: var(--warning);">
                  <i class="fas fa-print"></i> Print
                </button>
              </div>
            </div>
          </div>
        </body>
        </html>
      `;

      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    // =====================================================
    //                LIST ALL EMAILS
    // =====================================================
    const list = await env.EMAILS.list();
    let emails = [];

    for (const key of list.keys) {
      const data = await env.EMAILS.get(key.name);
      if (data) emails.push(JSON.parse(data));
    }

    // Sort newest first
    emails.sort((a, b) => Number(b.id) - Number(a.id));

    const totalEmails = emails.length;
    const unreadCount = 0; // You could add read/unread status to your email data

    const html = `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Email Inbox</title>
        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
        <style>
          :root {
            --primary: #4f46e5;
            --primary-dark: #4338ca;
            --secondary: #10b981;
            --danger: #ef4444;
            --light: #f8fafc;
            --dark: #1e293b;
            --gray: #64748b;
            --gray-light: #e2e8f0;
            --border-radius: 12px;
            --shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
            --transition: all 0.3s ease;
          }

          * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
          }

          body {
            font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: var(--dark);
            line-height: 1.6;
            min-height: 100vh;
          }

          .container {
            max-width: 1400px;
            margin: 0 auto;
            padding: 30px;
          }

          .dashboard {
            background: rgba(255, 255, 255, 0.95);
            backdrop-filter: blur(10px);
            border-radius: var(--border-radius);
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.1);
            overflow: hidden;
          }

          .header {
            background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
            color: white;
            padding: 40px;
            text-align: center;
          }

          .header h1 {
            font-size: 36px;
            margin-bottom: 10px;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 15px;
          }

          .stats {
            display: flex;
            justify-content: center;
            gap: 30px;
            margin-top: 20px;
            flex-wrap: wrap;
          }

          .stat-card {
            background: rgba(255, 255, 255, 0.15);
            padding: 15px 25px;
            border-radius: var(--border-radius);
            text-align: center;
            min-width: 150px;
          }

          .stat-number {
            font-size: 32px;
            font-weight: bold;
            display: block;
          }

          .stat-label {
            font-size: 14px;
            opacity: 0.9;
            text-transform: uppercase;
            letter-spacing: 1px;
          }

          .inbox-container {
            padding: 40px;
          }

          .inbox-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 30px;
            padding-bottom: 20px;
            border-bottom: 2px solid var(--gray-light);
          }

          .inbox-header h2 {
            color: var(--primary);
            font-size: 24px;
            display: flex;
            align-items: center;
            gap: 10px;
          }

          .refresh-btn {
            background: var(--secondary);
            color: white;
            border: none;
            padding: 12px 24px;
            border-radius: var(--border-radius);
            font-weight: 600;
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 8px;
            transition: var(--transition);
          }

          .refresh-btn:hover {
            transform: translateY(-2px);
            box-shadow: var(--shadow);
          }

          .email-list {
            display: flex;
            flex-direction: column;
            gap: 15px;
          }

          .email-item {
            background: white;
            border-radius: var(--border-radius);
            padding: 25px;
            display: flex;
            align-items: center;
            gap: 20px;
            transition: var(--transition);
            border: 2px solid transparent;
            box-shadow: var(--shadow);
          }

          .email-item:hover {
            transform: translateY(-3px);
            border-color: var(--primary);
            box-shadow: 0 10px 25px rgba(79, 70, 229, 0.1);
          }

          .email-icon {
            width: 50px;
            height: 50px;
            background: linear-gradient(135deg, var(--primary) 0%, var(--secondary) 100%);
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-size: 20px;
            flex-shrink: 0;
          }

          .email-content {
            flex: 1;
            min-width: 0;
          }

          .email-subject {
            font-size: 18px;
            font-weight: 600;
            color: var(--dark);
            margin-bottom: 8px;
            display: flex;
            align-items: center;
            gap: 10px;
          }

          .email-subject a {
            color: inherit;
            text-decoration: none;
            transition: var(--transition);
          }

          .email-subject a:hover {
            color: var(--primary);
          }

          .email-meta {
            display: flex;
            gap: 20px;
            color: var(--gray);
            font-size: 14px;
            margin-bottom: 5px;
            flex-wrap: wrap;
          }

          .email-from {
            display: flex;
            align-items: center;
            gap: 5px;
            font-weight: 500;
          }

          .email-date {
            display: flex;
            align-items: center;
            gap: 5px;
          }

          .email-preview {
            color: var(--gray);
            font-size: 14px;
            line-height: 1.5;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 600px;
          }

          .email-actions {
            display: flex;
            gap: 10px;
            flex-shrink: 0;
          }

          .action-btn {
            width: 40px;
            height: 40px;
            border-radius: 50%;
            border: none;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: var(--transition);
            font-size: 16px;
          }

          .view-btn {
            background: var(--primary);
            color: white;
          }

          .view-btn:hover {
            background: var(--primary-dark);
            transform: scale(1.1);
          }

          .delete-btn {
            background: var(--danger);
            color: white;
          }

          .delete-btn:hover {
            background: #dc2626;
            transform: scale(1.1);
          }

          .empty-state {
            text-align: center;
            padding: 60px 40px;
            color: var(--gray);
          }

          .empty-icon {
            font-size: 80px;
            color: var(--gray-light);
            margin-bottom: 20px;
          }

          .empty-state h3 {
            font-size: 24px;
            margin-bottom: 10px;
            color: var(--dark);
          }

          .empty-state p {
            font-size: 16px;
            max-width: 500px;
            margin: 0 auto 30px;
          }

          .footer {
            text-align: center;
            padding: 30px;
            color: var(--gray);
            font-size: 14px;
            border-top: 1px solid var(--gray-light);
            background: rgba(248, 250, 252, 0.5);
          }

          @media (max-width: 768px) {
            .container {
              padding: 15px;
            }
            
            .header {
              padding: 30px 20px;
            }
            
            .stats {
              gap: 15px;
            }
            
            .stat-card {
              min-width: 120px;
              padding: 12px 20px;
            }
            
            .inbox-container {
              padding: 20px;
            }
            
            .email-item {
              flex-direction: column;
              align-items: flex-start;
              gap: 15px;
            }
            
            .email-actions {
              align-self: flex-end;
            }
            
            .email-meta {
              flex-direction: column;
              gap: 5px;
            }
          }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="dashboard">
            <div class="header">
              <h1><i class="fas fa-inbox"></i> Email Inbox</h1>
              <p>Your personal email management dashboard</p>
              <div class="stats">
                <div class="stat-card">
                  <span class="stat-number">${totalEmails}</span>
                  <span class="stat-label">Total Emails</span>
                </div>
                <div class="stat-card">
                  <span class="stat-number">${unreadCount}</span>
                  <span class="stat-label">Unread</span>
                </div>
                <div class="stat-card">
                  <span class="stat-number">${totalEmails - unreadCount}</span>
                  <span class="stat-label">Read</span>
                </div>
              </div>
            </div>

            <div class="inbox-container">
              <div class="inbox-header">
                <h2><i class="fas fa-list"></i> All Emails</h2>
                <button class="refresh-btn" onclick="window.location.reload()">
                  <i class="fas fa-sync-alt"></i> Refresh
                </button>
              </div>

              ${totalEmails === 0 ? `
                <div class="empty-state">
                  <div class="empty-icon"><i class="fas fa-envelope-open"></i></div>
                  <h3>No emails yet</h3>
                  <p>Your inbox is empty. Emails sent to your worker will appear here.</p>
                </div>
              ` : `
                <div class="email-list">
                  ${emails.map(email => {
                    const formattedDate = new Date(email.date).toLocaleString();
                    const preview = email.body.length > 150 
                      ? email.body.substring(0, 150) + '...' 
                      : email.body;
                    const iconLetter = email.from.charAt(0).toUpperCase();
                    
                    return `
                      <div class="email-item">
                        <div class="email-icon">${iconLetter}</div>
                        <div class="email-content">
                          <div class="email-subject">
                            <a href="/?view=${email.id}">${escapeHTML(email.subject)}</a>
                            ${email.contentType === 'text/html' ? 
                              '<span style="font-size:12px; background:#10b981; color:white; padding:2px 8px; border-radius:10px;">HTML</span>' : ''}
                          </div>
                          <div class="email-meta">
                            <span class="email-from"><i class="fas fa-user"></i> ${escapeHTML(email.from)}</span>
                            <span class="email-date"><i class="fas fa-clock"></i> ${formattedDate}</span>
                          </div>
                          <div class="email-preview">${escapeHTML(preview)}</div>
                        </div>
                        <div class="email-actions">
                          <a href="/?view=${email.id}" class="action-btn view-btn" title="View email">
                            <i class="fas fa-eye"></i>
                          </a>
                          <a href="/?delete=${email.id}" class="action-btn delete-btn" 
                             onclick="return confirm('Are you sure you want to delete this email?')" 
                             title="Delete email">
                            <i class="fas fa-trash-alt"></i>
                          </a>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              `}
            </div>

            <div class="footer">
              <p><i class="fas fa-code"></i> Powered by Cloudflare Workers • ${new Date().getFullYear()}</p>
              <p style="margin-top: 5px; font-size: 12px; opacity: 0.7;">
                Emails are stored temporarily and may be deleted
              </p>
            </div>
          </div>
        </div>

        <script>
          // Auto-refresh every 30 seconds
          setInterval(() => {
            window.location.reload();
          }, 30000);

          // Add subtle animation to new emails
          document.addEventListener('DOMContentLoaded', function() {
            const emails = document.querySelectorAll('.email-item');
            emails.forEach((email, index) => {
              email.style.animationDelay = (index * 0.1) + 's';
            });
          });
        </script>
      </body>
      </html>
    `;

    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
};

// =====================================================
//                HTML ESCAPE (XSS PROTECTION)
// =====================================================
function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// =====================================================
//       QUOTED-PRINTABLE UTF-8 DECODER
// =====================================================
function decodeQuotedPrintableUtf8(input) {
  if (!input) return "";

  let cleaned = input.replace(/=\r?\n/g, "");

  const bytes = [];
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === "=") {
      const hex = cleaned.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 2;
      } else {
        bytes.push("=".charCodeAt(0));
      }
    } else {
      bytes.push(ch.charCodeAt(0));
    }
  }

  return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
}

// =====================================================
//          BASE64 UTF-8 DECODER
// =====================================================
function decodeBase64Utf8(input) {
  if (!input) return "";
  const cleaned = input.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8").decode(bytes);
}
