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
              <button onclick="toggleRaw(this)" class="btn btn-outline btn-sm">View Raw HTML</button>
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
          <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
          <style>
            :root {
              --primary: #1a1a1a;
              --primary-light: #2d2d2d;
              --secondary: #64748b;
              --accent: #0ea5e9;
              --accent-light: #38bdf8;
              --background: #fafafa;
              --surface: #ffffff;
              --border: #e2e8f0;
              --danger: #ef4444;
              --warning: #f59e0b;
              --success: #10b981;
              --text-primary: #1e293b;
              --text-secondary: #64748b;
              --text-muted: #94a3b8;
              --radius-sm: 6px;
              --radius-md: 10px;
              --radius-lg: 14px;
              --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.08);
              --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
              --shadow-lg: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);
              --transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
              --transition-fast: all 0.15s ease;
              --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              --font-mono: 'JetBrains Mono', 'Fira Code', 'Courier New', monospace;
            }

            * {
              margin: 0;
              padding: 0;
              box-sizing: border-box;
            }

            html {
              font-size: 16px;
              scroll-behavior: smooth;
            }

            body {
              font-family: var(--font-sans);
              background-color: var(--background);
              color: var(--text-primary);
              line-height: 1.7;
              font-weight: 400;
              min-height: 100vh;
              padding: 24px;
              -webkit-font-smoothing: antialiased;
              -moz-osx-font-smoothing: grayscale;
            }

            .container {
              max-width: 1200px;
              margin: 0 auto;
            }

            .header {
              display: flex;
              justify-content: space-between;
              align-items: center;
              margin-bottom: 32px;
              padding-bottom: 24px;
              border-bottom: 1px solid var(--border);
            }

            .header h1 {
              color: var(--text-primary);
              font-size: 24px;
              font-weight: 600;
              display: flex;
              align-items: center;
              gap: 12px;
              letter-spacing: -0.5px;
            }

            .btn {
              display: inline-flex;
              align-items: center;
              justify-content: center;
              gap: 8px;
              padding: 10px 20px;
              font-weight: 500;
              font-size: 14px;
              border-radius: var(--radius-md);
              cursor: pointer;
              border: 1px solid transparent;
              transition: var(--transition);
              text-decoration: none;
              white-space: nowrap;
            }

            .btn-primary {
              background-color: var(--primary);
              color: white;
              border-color: var(--primary);
            }

            .btn-primary:hover {
              background-color: var(--primary-light);
              transform: translateY(-1px);
              box-shadow: var(--shadow-sm);
            }

            .btn-outline {
              background-color: transparent;
              color: var(--primary);
              border-color: var(--primary);
            }

            .btn-outline:hover {
              background-color: var(--primary);
              color: white;
              transform: translateY(-1px);
              box-shadow: var(--shadow-sm);
            }

            .btn-danger {
              background-color: var(--danger);
              color: white;
              border-color: var(--danger);
            }

            .btn-danger:hover {
              background-color: #dc2626;
              transform: translateY(-1px);
              box-shadow: var(--shadow-sm);
            }

            .btn-sm {
              padding: 8px 16px;
              font-size: 13px;
            }

            .email-view {
              background-color: var(--surface);
              border-radius: var(--radius-lg);
              box-shadow: var(--shadow-md);
              overflow: hidden;
            }

            .email-header {
              background-color: var(--primary);
              color: white;
              padding: 32px;
            }

            .email-header h2 {
              font-size: 22px;
              font-weight: 600;
              margin-bottom: 20px;
              word-break: break-word;
              letter-spacing: -0.25px;
            }

            .email-meta {
              display: grid;
              grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
              gap: 16px;
              background-color: rgba(255, 255, 255, 0.08);
              backdrop-filter: blur(4px);
              border-radius: var(--radius-md);
              padding: 24px;
              margin-top: 24px;
            }

            .meta-item {
              display: flex;
              flex-direction: column;
            }

            .meta-label {
              font-size: 11px;
              font-weight: 500;
              color: rgba(255, 255, 255, 0.7);
              text-transform: uppercase;
              letter-spacing: 0.5px;
              margin-bottom: 6px;
            }

            .meta-value {
              font-weight: 600;
              font-size: 15px;
              word-break: break-word;
              color: white;
            }

            .email-body {
              padding: 32px;
            }

            .plain-email {
              white-space: pre-wrap;
              font-size: 16px;
              line-height: 1.8;
              color: var(--text-primary);
              background-color: var(--surface);
              border: 1px solid var(--border);
              border-radius: var(--radius-md);
              padding: 24px;
            }

            .html-email {
              background-color: var(--surface);
              border: 1px solid var(--border);
              border-radius: var(--radius-md);
              overflow: hidden;
            }

            .html-frame {
              width: 100%;
              height: 520px;
              border: none;
              border-radius: var(--radius-md);
              box-shadow: inset 0 0 0 rgba(0,0,0,0.05);
              background-color: var(--surface);
            }

            .raw-toggle {
              margin-top: 20px;
              display: flex;
              align-items: center;
              gap: 10px;
            }

            .raw-html {
              background-color: var(--text-primary);
              color: var(--surface);
              font-family: var(--font-mono);
              font-size: 13px;
              border-radius: var(--radius-md);
              padding: 16px;
              overflow-x: auto;
              margin-top: 12px;
              border: 1px solid var(--border);
            }

            .action-buttons {
              display: flex;
              gap: 12px;
              margin-top: 32px;
              padding-top: 24px;
              border-top: 1px solid var(--border);
            }

            @media (max-width: 768px) {
              body {
                padding: 16px;
              }

              .header {
                flex-direction: column;
                gap: 16px;
                align-items: flex-start;
              }

              .email-meta {
                grid-template-columns: 1fr;
              }

              .action-buttons {
                flex-direction: column;
                gap: 12px;
              }

              .btn {
                width: 100%;
                justify-content: center;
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
            --primary: #1a1a1a;
            --primary-light: #2d2d2d;
            --secondary: #64748b;
            --accent: #0ea5e9;
            --accent-light: #38bdf8;
            --background: #fafafa;
            --surface: #ffffff;
            --border: #e2e8f0;
            --danger: #ef4444;
            --warning: #f59e0b;
            --success: #10b981;
            --text-primary: #1e293b;
            --text-secondary: #64748b;
            --text-muted: #94a3b8;
            --radius-sm: 6px;
            --radius-md: 10px;
            --radius-lg: 14px;
            --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.08);
            --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
            --shadow-lg: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);
            --transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
            --transition-fast: all 0.15s ease;
            --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            --font-mono: 'JetBrains Mono', 'Fira Code', 'Courier New', monospace;
          }

          * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
          }

          html {
            font-size: 16px;
            scroll-behavior: smooth;
          }

          body {
            font-family: var(--font-sans);
            background-color: var(--background);
            color: var(--text-primary);
            line-height: 1.7;
            font-weight: 400;
            min-height: 100vh;
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
          }

          .container {
            max-width: 1400px;
            margin: 0 auto;
            padding: 32px;
          }

          .dashboard {
            background-color: var(--surface);
            border-radius: var(--radius-lg);
            box-shadow: var(--shadow-md);
            overflow: hidden;
          }

          .header {
            background-color: var(--primary);
            color: white;
            padding: 32px;
            text-align: center;
          }

          .header h1 {
            font-size: 28px;
            font-weight: 600;
            margin-bottom: 16px;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 16px;
            letter-spacing: -0.5px;
          }

          .stats {
            display: flex;
            justify-content: center;
            gap: 24px;
            margin-top: 24px;
            flex-wrap: wrap;
          }

          .stat-card {
            background-color: rgba(255, 255, 255, 0.08);
            backdrop-filter: blur(4px);
            border: 1px solid var(--border);
            border-radius: var(--radius-md);
            padding: 20px;
            text-align: center;
            min-width: 120px;
          }

          .stat-number {
            font-size: 28px;
            font-weight: 600;
            display: block;
            line-height: 1.2;
          }

          .stat-label {
            font-size: 12px;
            font-weight: 500;
            color: rgba(255, 255, 255, 0.7);
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin-top: 8px;
          }

          .inbox-container {
            padding: 32px;
          }

          .inbox-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 24px;
            padding-bottom: 16px;
            border-bottom: 1px solid var(--border);
          }

          .inbox-header h2 {
            color: var(--text-primary);
            font-size: 20px;
            font-weight: 600;
            display: flex;
            align-items: center;
            gap: 12px;
            letter-spacing: -0.25px;
          }

          .refresh-btn {
            background-color: var(--surface);
            color: var(--text-primary);
            border: 1px solid var(--border);
            padding: 10px 20px;
            font-weight: 500;
            font-size: 14px;
            border-radius: var(--radius-md);
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 8px;
            transition: var(--transition);
          }

          .refresh-btn:hover {
            background-color: var(--primary);
            color: white;
            transform: translateY(-1px);
            box-shadow: var(--shadow-sm);
          }

          .email-list {
            display: flex;
            flex-direction: column;
            gap: 16px;
          }

          .email-item {
            background-color: var(--surface);
            border: 1px solid var(--border);
            border-radius: var(--radius-lg);
            padding: 24px;
            display: flex;
            align-items: flex-start;
            gap: 20px;
            transition: var(--transition-fast);
            position: relative;
            overflow: hidden;
          }

          .email-item:hover {
            transform: translateY(-2px);
            box-shadow: var(--shadow-md);
            border-color: var(--accent);
          }

          .email-item::before {
            content: '';
            position: absolute;
            top: 0;
            left: 0;
            width: 4px;
            height: 100%;
            background-color: var(--accent);
            opacity: 0;
            transition: var(--transition-fast);
          }

          .email-item:hover::before {
            opacity: 1;
          }

          .email-icon {
            width: 48px;
            height: 48px;
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            font-weight: 600;
            font-size: 18px;
            color: var(--text-primary);
            background-color: var(--accent-light);
            border-radius: var(--radius-md);
          }

          .email-content {
            flex: 1;
            min-width: 0;
          }

          .email-subject {
            font-size: 18px;
            font-weight: 600;
            color: var(--text-primary);
            margin-bottom: 8px;
            display: flex;
            align-items: center;
            gap: 10px;
          }

          .email-subject a {
            color: inherit;
            text-decoration: none;
            transition: var(--transition-fast);
          }

          .email-subject a:hover {
            color: var(--accent);
          }

          .email-subject .content-type {
            font-size: 11px;
            font-weight: 500;
            padding: 2px 8px;
            border-radius: var(--radius-sm);
            background-color: rgba(14, 165, 233, 0.1);
            color: var(--accent);
            text-transform: uppercase;
            letter-spacing: 0.5px;
          }

          .email-meta {
            display: flex;
            gap: 16px;
            color: var(--text-secondary);
            font-size: 13px;
            margin-bottom: 6px;
            flex-wrap: wrap;
          }

          .email-from {
            display: flex;
            align-items: center;
            gap: 6px;
            font-weight: 500;
          }

          .email-date {
            display: flex;
            align-items: center;
            gap: 6px;
          }

          .email-preview {
            color: var(--text-muted);
            font-size: 14px;
            line-height: 1.6;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 500px;
            font-weight: 400;
          }

          .email-actions {
            display: flex;
            gap: 10px;
            flex-shrink: 0;
            margin-top: 12px;
          }

          .action-btn {
            width: 36px;
            height: 36px;
            border-radius: var(--radius-md);
            border: none;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: var(--transition-fast);
            font-size: 14px;
          }

          .view-btn {
            background-color: var(--accent);
            color: white;
          }

          .view-btn:hover {
            background-color: var(--accent-light);
            transform: translateY(-1px);
            box-shadow: var(--shadow-sm);
          }

          .delete-btn {
            background-color: var(--danger);
            color: white;
          }

          .delete-btn:hover {
            background-color: #dc2626;
            transform: translateY(-1px);
            box-shadow: var(--shadow-sm);
          }

          .empty-state {
            text-align: center;
            padding: 48px 32px;
            color: var(--text-secondary);
          }

          .empty-icon {
            font-size: 64px;
            color: var(--text-muted);
            margin-bottom: 24px;
          }

          .empty-state h3 {
            font-size: 20px;
            font-weight: 600;
            margin-bottom: 12px;
            color: var(--text-primary);
            letter-spacing: -0.25px;
          }

          .empty-state p {
            font-size: 15px;
            max-width: 480px;
            margin: 0 auto 24px;
            line-height: 1.6;
          }

          .footer {
            text-align: center;
            padding: 24px;
            color: var(--text-muted);
            font-size: 13px;
            border-top: 1px solid var(--border);
            background-color: var(--surface);
          }

          @media (max-width: 768px) {
            .container {
              padding: 20px;
            }

            .header {
              padding: 24px 16px;
            }

            .header h1 {
              font-size: 24px;
              gap: 12px;
            }

            .stats {
              gap: 16px;
              margin-top: 20px;
            }

            .stat-card {
              min-width: 100px;
              padding: 16px;
            }

            .stat-number {
              font-size: 24px;
            }

            .inbox-container {
              padding: 24px;
            }

            .inbox-header h2 {
              font-size: 18px;
            }

            .email-item {
              flex-direction: column;
              align-items: flex-start;
              gap: 16px;
              padding: 20px;
            }

            .email-icon {
              width: 44px;
              height: 44px;
              font-size: 16px;
            }

            .email-subject {
              font-size: 16px;
              margin-bottom: 6px;
            }

            .email-actions {
              align-self: flex-end;
              gap: 8px;
            }

            .email-meta {
              flex-wrap: wrap;
            }

            .action-btn {
              width: 32px;
              height: 32px;
              font-size: 13px;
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
                              '<span class="content-type">HTML</span>' : ''}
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
                             onclick="return confirm('Are you sure you want to delete this email? This action cannot be undone.')"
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
