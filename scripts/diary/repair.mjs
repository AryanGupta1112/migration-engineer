// Interop fixes for the pinned Diary revision and Studio 251 PSI output.
// Keep these local to the adapter. Other projects have different nullability contracts.
export function repair(source,name,diagnostics){
  const lines=source.split('\n');
  for(const row of diagnostics.split('\n')){
    const hit=row.match(/\/([^/]+\.kt):(\d+):\d+ (.*)/);
    if(!hit||hit[1]!==name)continue;
    const index=Number(hit[2])-1;
    if(hit[3].includes('hides member'))lines[index]=lines[index].replace('fun ','override fun ');
    if(hit[3].includes('cannot be reassigned')){
      const key=lines[index].match(/\b(\w+) =/)?.[1];
      if(!key)continue;
      for(let j=index-1;j>=0;j--){
        if(new RegExp('\\bval '+key+'\\b').test(lines[j])){
          lines[j]=lines[j].replace('val '+key,'var '+key);break;
        }
      }
    }
  }
  let text=lines.join('\n')
    .replaceAll('@Override','').replaceAll('===','==').replaceAll('!==','!=')
    .replace(/\bObject\b/g,'Any').replaceAll('getActionBar().','getActionBar()?.')
    .replaceAll('actionBar.set','actionBar?.set')
    .replace(/\b(String\.valueOf|Long\.parseLong|Long\.valueOf|Double\.parseDouble)/g,'java.lang.$1')
    .replaceAll('doubleValue()','toDouble()').replaceAll('e.getMessage()','e.message.orEmpty()')
    .replaceAll('TextWatcher()','TextWatcher').replaceAll('LocationListener()','LocationListener')
    .replaceAll('.size()','.size').replaceAll('source.size','source.size()')
    .replaceAll('.length()','.length').replaceAll('file.length','file.length()')
    .replaceAll('textView!!.length','textView!!.length()').replaceAll('.list().length','.list().orEmpty().size')
    .replaceAll('val line:String','var line:String')
    .replace(/while \(\(line = reader.readLine\(\)\) != null\)\s*\{/g,'while (true) {\nline = reader.readLine() ?: break')
    .replace(/val (prev|next):Int/g,'var $1:Int')
    .replace(/if \(\((prev|next) = (.*)\) == -1\)/g,'$1 = $2\nif ($1 == -1)')
    .replace(/\.equalsIgnoreCase\(([^()]*(?:\([^()]*\))?)\)/g,'.equals($1, true)')
    .replace(/\.matches\((DAY_FILE|MONTH_DIR|YEAR_DIR|"[^"]+")\)/g,'.matches(Regex($1))')
    .replaceAll('split("\\\\.")','split(".")')
    .replace(/(folder = preferences.getString\(.*\))/g,'$1!!')
    .replace(/internal var (folder:String|entry:Calendar)/g,'internal lateinit var $1')
    .replaceAll('entry.getValue()','entry.value')
    .replaceAll('fun onCreate(savedInstanceState:Bundle)', 'override fun onCreate(savedInstanceState:Bundle?)')
    .replaceAll('openInputStream(uri)','openInputStream(uri!!)')
    .replaceAll('openOutputStream(uri)','openOutputStream(uri!!)')
    .replaceAll('selection:String,','selection:String?,').replaceAll('selectionArgs:Array<String>)','selectionArgs:Array<String>?)');
  switch(name){
    case 'FileProvider.kt':
      return text.replaceAll('entrySet()','entries').replaceAll('root.getValue()','root.value')
        .replaceAll('!!.getValue()','!!.value').replaceAll('!!.getKey()','!!.key')
        .replaceAll('uri.getEncodedPath()','uri.getEncodedPath()!!').replaceAll('info.loadXml','info!!.loadXml')
        .replace(/ fun (insert|update|delete|query)\(/g,' override fun $1(')
        .replaceAll('values:ContentValues','values:ContentValues?')
        .replace('selectionArgs:Array<String>,','selectionArgs:Array<String>?,').replace('sortOrder:String)','sortOrder:String?)')
        .replace('val type:Int','var type:Int').replace(/while \(\(type = (.*?\.next\(\))\) != END_DOCUMENT\)/,'while ($1.also { type = it } != END_DOCUMENT)')
        .replace(/Array<(Any|String)>, newLength:Int\):Array<\1>/g,'Array<$1?>, newLength:Int):Array<$1?>');
    case 'DatePickerPreference.kt':
      return text.replace('protected val DEFAULT_VALUE','val DEFAULT_VALUE').replace('protected var value','var value')
        .replace('protected fun onSetInitialValue','protected override fun onSetInitialValue').replace('defaultValue:Any)','defaultValue:Any?)');
    case 'SettingsFragment.kt':
      return text.replace('fun onSharedPreferenceChanged','override fun onSharedPreferenceChanged').replace('key:String) {','key:String?) {\nif (key == null) return');
    case 'DiaryWidgetProvider.kt':return text.replace('var text = Diary.read','var text:CharSequence = Diary.read');
    case 'QueryHandler.kt':return text.replace('interface EventListener','fun interface EventListener')
      .replace(/fun (onQueryComplete|onInsertComplete)\(/g,'override fun $1(').replaceAll('object'+String.fromCharCode(96)+':Any,','object'+String.fromCharCode(96)+':Any?,');
    case 'Editor.kt':return text.replace('val accept = findViewById(','val accept = findViewById<View>(');
    case 'FileUtils.kt':
      return text.replace('var sComparator = {','var sComparator = Comparator<File> {')
        .replace(/var (sFileFilter|sDirFilter) = \{/g,'var $1 = java.io.FileFilter {')
        .replaceAll('getExternalStorageDirectory() +','getExternalStorageDirectory().toString() +')
        .replaceAll('.toLowerCase(','.lowercase(').replace('getMimeType(context, uri)):Bitmap','getMimeType(context, uri!!)):Bitmap')
        .replace('if (cursor.moveToFirst())','if (cursor != null && cursor.moveToFirst())')
        .replace('val id = cursor.getInt(0)','val id = cursor.getLong(0)')
        .replace('fun getMimeType(file:File):String {','fun getMimeType(file:File):String? {')
        .replaceAll('.query(uri, projection','.query(uri!!, projection');
    case 'Diary.kt':
      return text.replace(/uri = data!!\.getData\(\)(\s+doZip)/,'val uri = data!!.getData()$1')
        .replaceAll('getParcelableExtra(','getParcelableExtra<Uri>(').replaceAll('getParcelableArrayListExtra(','getParcelableArrayListExtra<Uri>(')
        .replaceAll('var text = textView!!.getText()','var text:CharSequence = textView!!.getText()')
        .replace(/(showEdit|showAccept) = \{/g,'$1 = Runnable {')
        .replaceAll('fileList:List<File>','fileList:MutableList<File>').replaceAll('ArrayList()','ArrayList<File>()')
        .replace('val list = ArrayList<File>()','val list = ArrayList<Calendar>()')
        .replace('val matches = ArrayList<File>()','val matches = ArrayList<String>()')
        .replace('arrayOfNulls<File>(0)','emptyArray<File>()')
        .replaceAll('findViewById(R.id.pathText)','findViewById<android.widget.EditText>(R.id.pathText)')
        .replace('private constructor():DayDecorator','constructor():DayDecorator')
        .replace('editable.charAt(matcher.start(1))','editable[matcher.start(1)]')
        .replace(/val (\w+_DELAY) = (\d+)/g,'val $1 = $2L')
        .replace('companion object {\nprivate val SWIPE_THRESHOLD = 256\nprivate val SWIPE_VELOCITY_THRESHOLD = 256\n}','private val SWIPE_THRESHOLD = 256\nprivate val SWIPE_VELOCITY_THRESHOLD = 256')
        .replace('text.charAt(end)','text[end]').replace('INDEX_TEMPLATE)\n}', 'INDEX_TEMPLATE)!!\n}')
        .replace('for (uri in media)\n{','for (item in media.orEmpty())\n{\nvar uri = item')
        .replace('if (GEO.equals(uri.getScheme()', 'if (GEO.equals(uri!!.getScheme()')
        .replaceAll('getLastKnownLocation(provider)','getLastKnownLocation(provider!!)')
        .replace('getOffsetForHorizontal(line, 0)','getOffsetForHorizontal(line, 0f)')
        .replace('fun onFling(e1:MotionEvent,','override fun onFling(e1:MotionEvent?,')
        .replace('val diffY = e2','if (e1 == null) return false\nval diffY = e2');
    default:return text;
  }
}
