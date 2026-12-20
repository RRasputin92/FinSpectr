/* ============================================================================
   ФинСпектр · установщик для Windows
   ----------------------------------------------------------------------------
   Один exe без внешних зависимостей: внутри него zip-архивом лежат два набора
   (встроенный ресурс FinSpectrPayload.zip): app/ — приложение на Electron,
   web/ — тот же интерфейс для окна браузера. По умолчанию ставится app/.

   Установка по-пользовательски, без прав администратора:
   %LOCALAPPDATA%\Programs\FinSpectr, ярлыки в меню «Пуск» и на рабочем столе,
   запись в «Программы и компоненты» со ссылкой на этот же exe (--uninstall).

   Сборка: npm run installer (scripts\build-installer.mjs → csc.exe из .NET).
   Ключи: --silent, --dir <путь>, --no-shortcuts, --uninstall, --web.
   ========================================================================== */
using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

namespace FinSpectr.Setup
{
    static class Program
    {
        internal const string AppName = "ФинСпектр";
        const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\FinSpectr";
        const string PayloadName = "FinSpectrPayload.zip";
        const string IconName = "FinSpectr.ico";
        const string UninstallerName = "FinSpectrUninstall.exe";

        internal static string InstallDir;
        internal static bool Silent;
        internal static bool NoShortcuts;
        internal static bool UninstallMode;
        internal static bool OpenAfter;
        internal static bool DesktopShortcut = true;
        /* Запасной режим: окно браузера вместо Electron-приложения (ключ --web). */
        internal static bool WebMode;

        [STAThread]
        static int Main(string[] args)
        {
            ParseArgs(args);
            if (UninstallMode) return Uninstall();

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            if (Silent)
            {
                try { Install(true); return 0; }
                catch (Exception) { return 1; }
            }
            Application.Run(new SetupForm());
            return 0;
        }

        static void ParseArgs(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--silent") Silent = true;
                else if (a == "--uninstall") UninstallMode = true;
                else if (a == "--no-shortcuts") NoShortcuts = true;
                else if (a == "--web") WebMode = true;
                else if (a == "--dir" && i + 1 < args.Length) InstallDir = args[++i];
            }
            if (string.IsNullOrEmpty(InstallDir))
            {
                InstallDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    @"Programs\FinSpectr");
            }
            InstallDir = Path.GetFullPath(InstallDir);
        }

        /* ------------------------------------------------------------ установка */
        internal static void Install(bool silent)
        {
            Directory.CreateDirectory(InstallDir);
            ExtractPayload(InstallDir);
            File.Copy(Assembly.GetExecutingAssembly().Location,
                Path.Combine(InstallDir, UninstallerName), true);
            if (!NoShortcuts)
            {
                WriteShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"));
                if (DesktopShortcut)
                {
                    WriteShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Desktop), AppName + ".lnk"));
                }
            }
            WriteRegistry();
            if (!silent && OpenAfter) Launch();
        }

        static string AppExe()
        {
            return Path.Combine(InstallDir, @"app\FinSpectr.exe");
        }

        /* Чем запускать установленное — одно место для ярлыков, реестра и запуска
           после установки: либо свой FinSpectr.exe, либо браузер с --app. */
        internal static void Target(out string target, out string arguments, out string icon)
        {
            if (!WebMode)
            {
                target = AppExe();
                arguments = "";
                icon = target;
                return;
            }
            icon = Path.Combine(InstallDir, IconName);
            string index = IndexPath();
            string browser = Browser();
            target = browser != null ? browser : index;
            arguments = browser != null ? "--app=\"" + new Uri(index).AbsoluteUri + "\"" : "";
        }

        /* В exe лежат два набора: app/ — приложение на Electron, web/ — тот же
           интерфейс для окна браузера. На диск попадает выбранный набор плюс
           общие файлы в корне zip (иконка, лицензия, README). */
        static void ExtractPayload(string dir)
        {
            string folder = WebMode ? "web/" : "app/";
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream stream = asm.GetManifestResourceStream(PayloadName))
            {
                if (stream == null) throw new InvalidOperationException("В установщике нет встроенных файлов.");
                using (ZipArchive zip = new ZipArchive(stream, ZipArchiveMode.Read))
                {
                    foreach (ZipArchiveEntry entry in zip.Entries)
                    {
                        // ZipArchiveEntry.FullName на Windows может отдавать '\', поэтому
                        // разделитель приводим к '/' до любых проверок.
                        string name = entry.FullName.Replace('\\', '/');
                        bool shared = name.IndexOf('/') < 0;
                        if (!shared && !name.StartsWith(folder, StringComparison.Ordinal)) continue;
                        // Префикс сохраняем: в папке установки должно быть app\ или web\,
                        // иначе файлы Electron лягут в корень вперемешку с ярлыками.
                        string rel = name.Replace('/', Path.DirectorySeparatorChar);
                        if (rel.Length == 0 || rel.EndsWith(Path.DirectorySeparatorChar.ToString())) continue;
                        string dest = Path.Combine(dir, rel);
                        Directory.CreateDirectory(Path.GetDirectoryName(dest));
                        using (Stream input = entry.Open())
                        using (FileStream output = File.Create(dest))
                        {
                            input.CopyTo(output);
                        }
                    }
                }
            }
        }

        internal static string Browser()
        {
            string x86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string x64 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                Path.Combine(x86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(x64, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(x86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(x64, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe")
            };
            foreach (string path in candidates)
            {
                if (File.Exists(path)) return path;
            }
            return null;
        }

        internal static string IndexPath()
        {
            return Path.Combine(InstallDir, "web", "index.html");
        }

        static void WriteShortcut(string linkPath)
        {
            string target, arguments, icon;
            Target(out target, out arguments, out icon);
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(shellType);
            object link = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { linkPath });
            Type linkType = link.GetType();
            linkType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { target });
            linkType.InvokeMember("Arguments", BindingFlags.SetProperty, null, link, new object[] { arguments });
            linkType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { InstallDir });
            linkType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { icon });
            linkType.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { AppName + " · анализ финансового состояния" });
            linkType.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
            Marshal.ReleaseComObject(link);
            Marshal.ReleaseComObject(shell);
        }

        static void WriteRegistry()
        {
            string uninstaller = Path.Combine(InstallDir, UninstallerName);
            string target, arguments, icon;
            Target(out target, out arguments, out icon);
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(RegKey))
            {
                key.SetValue("DisplayName", AppName + " " + SetupInfo.Version);
                key.SetValue("DisplayVersion", SetupInfo.Version);
                key.SetValue("Publisher", AppName);
                key.SetValue("DisplayIcon", icon);
                key.SetValue("InstallLocation", InstallDir);
                key.SetValue("UninstallString", "\"" + uninstaller + "\" --uninstall");
                key.SetValue("QuietUninstallString", "\"" + uninstaller + "\" --uninstall --silent");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                key.SetValue("EstimatedSize", DirSizeKb(InstallDir), RegistryValueKind.DWord);
            }
        }

        static int DirSizeKb(string dir)
        {
            long bytes = 0;
            foreach (string file in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
            {
                try { bytes += new FileInfo(file).Length; } catch (IOException) { }
            }
            return (int)Math.Max(1, bytes / 1024);
        }

        internal static void Launch()
        {
            string target, arguments, icon;
            Target(out target, out arguments, out icon);
            ProcessStart(target, arguments);
        }

        static void ProcessStart(string file, string arguments)
        {
            try
            {
                System.Diagnostics.Process.Start(file, arguments);
            }
            catch (Exception)
            {
                // Запуск не должен ломать установку: приложение уже на диске.
            }
        }

        /* ------------------------------------------------------------- удаление */
        static int Uninstall()
        {
            // Установка могла быть в другую папку (--dir): тогда её берём из
            // расположения самого деинсталлятора, а не из умолчания.
            if (!Directory.Exists(Path.Combine(InstallDir, "app")) && !Directory.Exists(Path.Combine(InstallDir, "web")))
            {
                InstallDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            }
            if (!Silent)
            {
                string text = "Удалить «" + AppName + "» с этого компьютера?\n\n" +
                    "Данные рабочего места и выгруженные файлы останутся на месте.";
                if (MessageBox.Show(text, AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Question,
                    MessageBoxDefaultButton.Button2) != DialogResult.Yes) return 0;
            }
            RemoveLink(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk"));
            RemoveLink(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Desktop), AppName + ".lnk"));
            try { Registry.CurrentUser.DeleteSubKeyTree(RegKey, false); }
            catch (Exception) { }
            // exe не может удалить сам себя: папку снимает отложенная команда cmd.
            string command = "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + InstallDir + "\"";
            System.Diagnostics.ProcessStartInfo info = new System.Diagnostics.ProcessStartInfo("cmd.exe", command);
            info.CreateNoWindow = true;
            info.UseShellExecute = false;
            info.WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden;
            try { System.Diagnostics.Process.Start(info); }
            catch (Exception) { }
            return 0;
        }

        static void RemoveLink(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); }
            catch (Exception) { }
        }
    }

    /* ------------------------------------------------------------- диалог */
    class SetupForm : Form
    {
        readonly RadioButton appMode;
        readonly RadioButton webMode;
        readonly CheckBox desktop;
        readonly CheckBox open;
        readonly Button install;
        readonly Button cancel;
        readonly ProgressBar bar;
        readonly Label hint;

        public SetupForm()
        {
            Text = "Установка " + Program.AppName + " " + SetupInfo.Version;
            ClientSize = new Size(520, 392);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;

            Label title = new Label();
            title.Text = Program.AppName;
            title.Font = new Font("Segoe UI Semibold", 18F);
            title.ForeColor = Color.FromArgb(8, 13, 26);
            title.SetBounds(24, 18, 440, 34);
            Controls.Add(title);

            Label sub = new Label();
            sub.Text = "Рабочее место финансового аналитика · версия " + SetupInfo.Version;
            sub.ForeColor = Color.FromArgb(100, 118, 154);
            sub.SetBounds(26, 52, 440, 20);
            Controls.Add(sub);

            Label modeLabel = new Label();
            modeLabel.Text = "Способ запуска:";
            modeLabel.ForeColor = Color.FromArgb(100, 118, 154);
            modeLabel.SetBounds(26, 84, 460, 20);
            Controls.Add(modeLabel);

            appMode = new RadioButton();
            appMode.Text = "Приложение FinSpectr.exe — свой Chromium, меню и печать";
            appMode.Checked = true;
            appMode.SetBounds(26, 106, 470, 22);
            Controls.Add(appMode);

            webMode = new RadioButton();
            webMode.Text = "Окно браузера (Edge или Chrome) — без установки Chromium";
            webMode.SetBounds(26, 130, 470, 22);
            Controls.Add(webMode);

            Label path = new Label();
            path.Text = "Папка установки:\n" + Program.InstallDir;
            path.SetBounds(26, 162, 470, 42);
            Controls.Add(path);

            desktop = new CheckBox();
            desktop.Text = "Ярлык на рабочем столе";
            desktop.Checked = true;
            desktop.SetBounds(26, 210, 400, 22);
            Controls.Add(desktop);

            open = new CheckBox();
            open.Text = "Открыть " + Program.AppName + " после установки";
            open.Checked = true;
            open.SetBounds(26, 234, 400, 22);
            Controls.Add(open);

            hint = new Label();
            hint.Text = "Установка не требует прав администратора. Данные рабочего места\n" +
                "хранятся в профиле пользователя и при удалении не стираются.";
            hint.ForeColor = Color.FromArgb(100, 118, 154);
            hint.SetBounds(26, 262, 470, 36);
            Controls.Add(hint);

            bar = new ProgressBar();
            bar.Style = ProgressBarStyle.Marquee;
            bar.Visible = false;
            bar.SetBounds(26, 314, 468, 8);
            Controls.Add(bar);

            install = new Button();
            install.Text = "Установить";
            install.SetBounds(306, 328, 100, 30);
            install.Click += OnInstall;
            Controls.Add(install);

            cancel = new Button();
            cancel.Text = "Отмена";
            cancel.SetBounds(414, 328, 80, 30);
            cancel.Click += delegate { Close(); };
            Controls.Add(cancel);

            AcceptButton = install;
            CancelButton = cancel;
        }

        void OnInstall(object sender, EventArgs e)
        {
            install.Enabled = false;
            cancel.Enabled = false;
            desktop.Enabled = false;
            open.Enabled = false;
            appMode.Enabled = false;
            webMode.Enabled = false;
            bar.Visible = true;
            Program.DesktopShortcut = desktop.Checked;
            Program.OpenAfter = open.Checked;
            Program.WebMode = webMode.Checked;
            Application.DoEvents();
            try
            {
                Program.Install(false);
            }
            catch (Exception ex)
            {
                bar.Visible = false;
                install.Enabled = true;
                cancel.Enabled = true;
                desktop.Enabled = true;
                open.Enabled = true;
                appMode.Enabled = true;
                webMode.Enabled = true;
                MessageBox.Show("Не удалось установить приложение:\n" + ex.Message,
                    Program.AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            bar.Visible = false;
            hint.Text = "Готово. Ярлык — в меню «Пуск», удаление — в «Программах и компонентах».";
            install.Text = "Закрыть";
            install.Enabled = true;
            install.Click -= OnInstall;
            install.Click += delegate { Close(); };
            cancel.Visible = false;
        }
    }
}
